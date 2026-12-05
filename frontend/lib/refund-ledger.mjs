import {createHash} from 'node:crypto';
export const refundKey=(leadId,proId)=>createHash('sha256').update(JSON.stringify([leadId,proId])).digest('hex');
// Verify the original net debit from persisted purchase evidence, never today's price
// or a bonus recomputed from current preferences. Legacy automatic purchases
// without immutable evidence require read-only historical review.
export async function refundBasis(D,leadId,proId){
 const q={leadId,proId},tx=D.collection('credits_transactions');
 const reveals=await tx.find({...q,type:{$in:['reveal','auto_reveal']}}).limit(2).toArray();
 const r=reveals[0],gross=-r?.amount;
 if(reveals.length!==1||!Number.isSafeInteger(r?.amount)||gross<=0)throw Error('Ambiguous reveal evidence');
 const bonuses=await tx.find({...q,type:'auto_match_bonus'}).limit(2).toArray();
 if(!r.purchaseAttempt){
  if(r.type!=='reveal'||bonuses.length)throw Error('Historical automatic purchase requires read-only review');
  return {cost:gross,gross,bonus:0,purchaseAttempt:null,reveal:r};
 }
 const key=refundKey(leadId,proId),claim=await D.collection('lead_purchase_claims').findOne({_id:key});
 if(!claim||claim.version!==1||claim.state!=='completed'||claim.leadId!==leadId||claim.proId!==proId||claim.attempt!==r.purchaseAttempt||claim.cost!==gross||!r.revealedAt||r._id!=='lead-purchase:'+key||!['manual','auto'].includes(claim.mode)||r.type!==(claim.mode==='auto'?'auto_reveal':'reveal')||!Number.isSafeInteger(claim.bonus)||claim.bonus<0||claim.bonus>=gross||(claim.mode==='manual'&&claim.bonus!==0))throw Error('Incomplete or conflicting purchase evidence');
 const bonus=claim.bonus;
 if(bonuses.length!==(bonus?1:0)||(bonus&&(bonuses[0]._id!=='lead-purchase:'+key+':bonus'||bonuses[0].purchaseAttempt!==claim.attempt||bonuses[0].amount!==bonus)))throw Error('Conflicting promotional evidence');
 const profile=await D.collection('pro_profiles').findOne({_id:claim.profileRecordId,id:proId,userId:claim.userId});
 const mark=profile?.leadPurchaseGrants?.[claim.attempt];
 const lead=await D.collection('leads').findOne({_id:claim.leadRecordId,id:leadId});
 const slot=lead?.leadPurchaseSlots?.[key];
 if(!mark||mark.state!=='accepted'||mark.claimId!==key||mark.cost!==gross||mark.bonus!==bonus||!Number.isSafeInteger(mark.before)||!Number.isSafeInteger(mark.after)||mark.before-mark.after!==gross-bonus||slot?.state!=='committed'||slot.attempt!==claim.attempt||!lead.revealedBy?.includes(proId))throw Error('Purchase accounting evidence requires review');
 return {cost:gross-bonus,gross,bonus,purchaseAttempt:claim.attempt,reveal:r,userId:claim.userId,profileRecordId:claim.profileRecordId};
}
export function refundAmount(decision,cost){
 if(!Number.isSafeInteger(cost)||cost<=0)throw Error('Invalid net credit cost');
 if(['auto_full','admin_full'].includes(decision))return cost;
 if(['auto_partial','admin_partial'].includes(decision))return Math.ceil(cost/2);
 if(['auto_none','admin_none'].includes(decision))return 0;
 throw Error('Unsupported refund decision');
}
function sameRecord(a,b){
 return a===b||(a?._bsontype==='ObjectId'&&b?._bsontype==='ObjectId'&&a.equals(b));
}
async function refundProfile(D,proId,basis,claim=null){
 const rows=await D.collection('pro_profiles').find({id:proId}).limit(2).toArray();
 if(rows.length!==1||typeof rows[0].userId!=='string'||!rows[0].userId||rows[0]._id==null)throw Error('Refund account missing or ambiguous');
 const p=rows[0];
 if(basis.purchaseAttempt&&(p.userId!==basis.userId||!sameRecord(p._id,basis.profileRecordId)))throw Error('Original purchase account changed');
 if(claim&&(p.userId!==claim.userId||(claim.profileRecordId!=null&&!sameRecord(p._id,claim.profileRecordId))))throw Error('Refund claim account changed');
 return p;
}
export async function completeRefund(D,claim){
 if(claim.version!==1||claim._id!==refundKey(claim.leadId,claim.proId)||!Number.isSafeInteger(claim.amount)||claim.amount<0||claim.amount>claim.cost)throw Error('Invalid refund claim');
 // Never change a completed historical refund. Pending claims with old gross
 // accounting are blocked for review, not automatically rewritten or clawed back.
 const basis=await refundBasis(D,claim.leadId,claim.proId);
 if(claim.amount!==refundAmount(claim.decision,basis.cost)||claim.cost!==basis.cost)throw Error('Existing refund claim requires net-cost review');
 const original=await D.collection('refund_decisions').findOne({id:claim.decisionId,leadId:claim.leadId,proId:claim.proId});
 if(!original||!['pending_review','fulfillment_pending','applied'].includes(original.status)||(original.status==='applied'&&(original.decision!==claim.decision||original.refundCredits!==claim.amount)))throw Error('Refund decision conflict');
 const account=await refundProfile(D,claim.proId,basis,claim);
 const profiles=D.collection('pro_profiles'),q={_id:account._id,id:claim.proId,userId:claim.userId},mark='refundGrants.'+claim._id;
 if(claim.amount){
  for(let i=0;i<40;i++){
   const p=await profiles.findOne(q);
   if(!p)throw Error('Refund account changed');
   if(p.refundGrants?.[claim._id]===claim.amount)break;
   if(p.refundGrants?.[claim._id]!==undefined||!Number.isSafeInteger(p.credits)||p.credits<0||!Number.isSafeInteger(p.credits+claim.amount))throw Error('Refund balance or marker requires review');
   const result=await profiles.updateOne({...q,[mark]:{$exists:false},credits:p.credits},{$inc:{credits:claim.amount},$set:{[mark]:claim.amount}});
   if(result.modifiedCount===1)break;
  }
  const p=await profiles.findOne(q);
  if(p?.refundGrants?.[claim._id]!==claim.amount)throw Error('Refund pending reconciliation');
  const id='refund:'+claim._id;
  await D.collection('credits_transactions').updateOne({_id:id},{$setOnInsert:{id,proId:claim.proId,leadId:claim.leadId,refundDecisionId:claim.decisionId,amount:claim.amount,type:'refund',status:'paid',createdAt:claim.createdAt}},{upsert:true});
  await D.collection('notifications').updateOne({_id:id+':notice'},{$setOnInsert:{id:id+':notice',userId:claim.userId,type:'credit',title:'Guarantee credits refunded',body:'Your guarantee refund has been recorded.',read:false,link:'/pro/wallet',createdAt:claim.createdAt}},{upsert:true});
 }
 await D.collection('refund_decisions').updateOne({id:claim.decisionId,leadId:claim.leadId,proId:claim.proId,status:{$in:['pending_review','fulfillment_pending']}},{$set:{status:'applied',decision:claim.decision,refundCredits:claim.amount,reason:claim.reason,adminId:claim.adminId||null,appliedAt:new Date()}});
 const decision=await D.collection('refund_decisions').findOne({id:claim.decisionId,leadId:claim.leadId,proId:claim.proId});
 if(decision?.status!=='applied'||decision.decision!==claim.decision||decision.refundCredits!==claim.amount)throw Error('Refund decision conflict');
 await D.collection('refund_claims').updateOne({_id:claim._id,state:'pending'},{$set:{state:'completed',completedAt:new Date()},$unset:{nextAttemptAt:1}});
 return claim;
}
export async function claimRefund(D,doc,{decision,amount,reason,adminId}){
 const key=refundKey(doc.leadId,doc.proId),claims=D.collection('refund_claims');
 let claim=await claims.findOne({_id:key});
 if(!claim){
  if(!['pending_review','fulfillment_pending'].includes(doc.status))throw Error('Legacy refund requires review');
  const basis=await refundBasis(D,doc.leadId,doc.proId),cost=basis.cost;
  const pro=await refundProfile(D,doc.proId,basis);
  if(!pro?.userId||!Number.isSafeInteger(amount)||amount!==refundAmount(decision,cost))throw Error('Invalid refund amount');
  const prior=await D.collection('credits_transactions').findOne({leadId:doc.leadId,proId:doc.proId,type:'refund'});
  const priorDecision=await D.collection('refund_decisions').findOne({leadId:doc.leadId,proId:doc.proId,status:{$in:['applied','denied']}});
  if(prior||priorDecision){
   claim=await claims.findOne({_id:key});
   if(!claim)throw Error('Historical refund requires review');
   if(claim.decisionId!==doc.id||claim.decision!==decision||claim.amount!==amount)throw Error('Conflicting refund decision');
   return claim.state==='completed'?claim:completeRefund(D,claim);
  }
  const proposed={_id:key,version:1,state:'pending',leadId:doc.leadId,proId:doc.proId,userId:pro.userId,profileRecordId:pro._id,decisionId:doc.id,decision,amount,cost,grossCost:basis.gross,automaticBonus:basis.bonus,refundPolicyVersion:2,purchaseAttempt:basis.purchaseAttempt,reason,adminId:adminId||null,createdAt:new Date()};
  try{await claims.insertOne(proposed);}catch(e){if(e.code!==11000)throw e;}
  claim=await claims.findOne({_id:key});
 }
 if(claim.decisionId!==doc.id||claim.decision!==decision||claim.amount!==amount)throw Error('Conflicting refund decision');
 return claim.state==='completed'?claim:completeRefund(D,claim);
}
export async function reconcileRefunds(D){
 const now=new Date(),claims=D.collection('refund_claims');
 // Recover only deterministic automatic decisions, never arbitrary legacy/admin records.
 const decisions=D.collection('refund_decisions');
 const pending=await decisions.find({status:'fulfillment_pending',decision:{$in:['auto_full','auto_partial','auto_none']},$or:[{recoveryNextAt:{$exists:false}},{recoveryNextAt:{$lte:now}}]}).sort({createdAt:1}).limit(25).toArray();
 for(const doc of pending){
  try{
   if(doc._id!=='refund:'+refundKey(doc.leadId,doc.proId)||doc.id!==doc._id)throw Error('Legacy decision requires review');
   const existing=await claims.findOne({_id:refundKey(doc.leadId,doc.proId)});
   if(existing){await decisions.updateOne({_id:doc._id,status:'fulfillment_pending'},{$set:{recoveryNextAt:new Date(now.getTime()+300000)}});continue;}
   const basis=await refundBasis(D,doc.leadId,doc.proId);
   if(doc.refundCredits!==refundAmount(doc.decision,basis.cost))throw Error('Existing automatic refund requires net-cost review');
   await claimRefund(D,doc,{decision:doc.decision,amount:doc.refundCredits,reason:doc.reason});
  }catch{await decisions.updateOne({_id:doc._id,status:'fulfillment_pending'},{$set:{recoveryNextAt:new Date(now.getTime()+300000),recoveryError:'reconciliation_required'}});}
 }
 const rows=await claims.find({state:'pending',$or:[{nextAttemptAt:{$exists:false}},{nextAttemptAt:{$lte:now}}]}).sort({createdAt:1}).limit(25).toArray();
 for(const claim of rows){
  try{await completeRefund(D,claim);}catch{await claims.updateOne({_id:claim._id,state:'pending'},{$set:{nextAttemptAt:new Date(now.getTime()+300000)},$inc:{attempts:1}});}
 }
}
