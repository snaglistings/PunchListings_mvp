import {createHash} from 'node:crypto';
export const refundKey=(leadId,proId)=>createHash('sha256').update(JSON.stringify([leadId,proId])).digest('hex');
export async function completeRefund(D,claim){
 if(claim.version!==1||claim._id!==refundKey(claim.leadId,claim.proId)||!Number.isSafeInteger(claim.amount)||claim.amount<0||claim.amount>claim.cost)throw Error('Invalid refund claim');
 const profiles=D.collection('pro_profiles'),q={id:claim.proId,userId:claim.userId},mark='refundGrants.'+claim._id;
 if(claim.amount){
  await profiles.updateOne({...q,[mark]:{$exists:false}},{$inc:{credits:claim.amount},$set:{[mark]:claim.amount}});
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
  const reveal=await D.collection('credits_transactions').findOne({leadId:doc.leadId,proId:doc.proId,type:{$in:['reveal','auto_reveal']}});
  const cost=Math.abs(reveal?.amount);
  const pro=await D.collection('pro_profiles').findOne({id:doc.proId});
  if(!pro?.userId||!Number.isSafeInteger(cost)||!Number.isSafeInteger(amount)||amount<0||amount>cost)throw Error('Invalid refund amount');
  if(await D.collection('credits_transactions').findOne({leadId:doc.leadId,proId:doc.proId,type:'refund'}))throw Error('Historical refund requires review');
  if(await D.collection('refund_decisions').findOne({leadId:doc.leadId,proId:doc.proId,status:{$in:['applied','denied']}}))throw Error('Historical decision requires review');
  const proposed={_id:key,version:1,state:'pending',leadId:doc.leadId,proId:doc.proId,userId:pro.userId,decisionId:doc.id,decision,amount,cost,reason,adminId:adminId||null,createdAt:new Date()};
  try{await claims.insertOne(proposed);}catch(e){if(e.code!==11000)throw e;}
  claim=await claims.findOne({_id:key});
 }
 if(claim.decisionId!==doc.id||claim.decision!==decision||claim.amount!==amount)throw Error('Conflicting refund decision');
 return claim.state==='completed'?claim:completeRefund(D,claim);
}
export async function reconcileRefunds(D){
 const now=new Date(),claims=D.collection('refund_claims');
 const rows=await claims.find({state:'pending',$or:[{nextAttemptAt:{$exists:false}},{nextAttemptAt:{$lte:now}}]}).sort({createdAt:1}).limit(25).toArray();
 for(const claim of rows){
  try{await completeRefund(D,claim);}catch{await claims.updateOne({_id:claim._id,state:'pending'},{$set:{nextAttemptAt:new Date(now.getTime()+300000)},$inc:{attempts:1}});}
 }
}
