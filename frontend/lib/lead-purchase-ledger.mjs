import {matchEmailIntent} from './communication-email.mjs';
import {matchesExplicit,loadCatalog,classifyLead,validateQualifications,validateMatch} from './trade-catalog.mjs';
import {createHash,randomUUID} from 'node:crypto';
const validId=x=>typeof x==='string'&&x.length>0&&x.length<=128;
const key=(l,p)=>createHash('sha256').update(JSON.stringify([l,p])).digest('hex');
const active=['new','active','revealed'];
const delay=73*3600000;
const conflict=(status,error)=>({status,error});
export function leadCap(score){const n=score?.maxBuyers;return Number.isSafeInteger(n)&&n>0?Math.min(5,n):5;}
export function safeLead(lead){const {_id,leadPurchaseSlots,leadPurchaseVersion,leadPurchaseHeldCount,guestVerification,publicationEvidence,photoEmailEvents,photoEmailPending,photoEmailRevision,photoEmailRecordedAt,photoEmailNextAt,leadEmailRecipients,leadEmailIntentVersion,leadEmailRecordedAt,leadEmailNextAt,leadEmailError,...out}=lead;return out;}
async function single(D,name,filter){const rows=await D.collection(name).find(filter).limit(2).toArray();return rows.length===1?rows[0]:null;}
async function once(D,name,id,doc,fields){
 const c=D.collection(name);
 try{await c.updateOne({_id:id},{$setOnInsert:doc},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
 const row=await c.findOne({_id:id});
 if(!row||fields.some(k=>row[k]!==doc[k]))throw Error('Lead purchase evidence conflict');
 return row;
}
function available(lead,now){
 return active.includes(lead.status)&&(!lead.expiresAt||(Number.isFinite(+new Date(lead.expiresAt))&&+new Date(lead.expiresAt)>+now));
}
async function matchesAuto(D,p,l,cost){
 try{
  const user=await single(D,'users',{id:p.userId});
  if(!user||user.role!=='pro'||(user.status!=null&&user.status!=='active'))return false;
  const catalog=await loadCatalog(D);
  const cls=classifyLead(l,catalog),q=validateQualifications(p.qualifications,catalog);
  validateMatch(p.autoMatch,q,catalog);
  return matchesExplicit(p,{...l,...cls},cost);
 }catch{return false}
}
function leadState(l){
 const buyers=l.revealedBy??[],slots=l.leadPurchaseSlots??{};
 if(!Array.isArray(buyers)||buyers.some(x=>!validId(x))||new Set(buyers).size!==buyers.length||!slots||typeof slots!=='object'||Array.isArray(slots))throw Error('Lead capacity requires review');
 const held=Object.values(slots).filter(s=>s.state==='held');
 if((l.leadPurchaseHeldCount??0)!==held.length||held.some(s=>buyers.includes(s.proId)))throw Error('Lead reservation state conflict');
 return {buyers,slots,held};
}
const guard=l=>({_id:l._id,id:l.id,status:l.status,leadPurchaseVersion:l.leadPurchaseVersion??{$exists:false},revealedBy:l.revealedBy??{$exists:false}});
const bind=c=>({_id:c._id,attempt:c.attempt,state:'pending'});
const leadQuery=c=>({_id:c.leadRecordId,id:c.leadId});
const profileQuery=c=>({_id:c.profileRecordId,id:c.proId,userId:c.userId});
function validate(c){
 if(c.version!==1||c._id!==key(c.leadId,c.proId)||!validId(c.leadId)||!validId(c.proId)||!validId(c.userId)||!validId(c.attempt)||!['manual','auto'].includes(c.mode)||!Number.isSafeInteger(c.cost)||c.cost<=0||c.cost>100000||c.bonus!==(c.mode==='auto'?Math.round(c.cost/10):0)||!Number.isSafeInteger(c.cap)||c.cap<1||c.cap>5)throw Error('Invalid lead claim');
}
async function reserve(D,c){
 const leads=D.collection('leads'),path='leadPurchaseSlots.'+c._id;
 for(let i=0;i<40;i++){
  const l=await leads.findOne(leadQuery(c));if(!l)throw Error('Lead missing');
  const {buyers,slots,held}=leadState(l),prior=slots[c._id];
  if(prior?.attempt===c.attempt)return prior;
  if(prior?(prior.state!=='rejected'||prior.attempt!==c.previousAttempt):c.previousAttempt!==null)throw Error('Stale reservation generation');
  if(!await D.collection('lead_purchase_claims').findOne(bind(c)))throw Error('Inactive lead purchase claim');
  const now=new Date(),cap=leadCap(await D.collection('lead_scores').findOne({leadId:c.leadId}));
  let reason=null;
  if(!available(l,now))reason='lead_unavailable';
  else if(buyers.includes(c.proId))reason='already_revealed';
  else if(buyers.length+held.length>=Math.min(c.cap,cap))reason='capacity';
  else if(c.mode==='auto'&&(l.autoMatched||held.some(s=>s.mode==='auto')))reason='auto_already_matched';
  const slot={attempt:c.attempt,proId:c.proId,mode:c.mode,state:reason?'rejected':'held',reason,at:now};
  const result=await leads.updateOne(guard(l),{$set:{[path]:slot,leadPurchaseHeldCount:held.length+(reason?0:1)},$inc:{leadPurchaseVersion:1}});
  if(result.modifiedCount===1)return slot;
 }
 throw Error('Reservation contention; retry');
}
async function debit(D,c){
 const pcol=D.collection('pro_profiles'),path='leadPurchaseGrants.'+c.attempt;
 for(let i=0;i<40;i++){
  const p=await pcol.findOne(profileQuery(c));if(!p)throw Error('Purchase account missing');
  const old=p.leadPurchaseGrants?.[c.attempt];
  if(old){if(old.claimId!==c._id||old.cost!==c.cost||old.bonus!==c.bonus||!['accepted','rejected'].includes(old.state))throw Error('Debit marker conflict');return old;}
  const l=await D.collection('leads').findOne(leadQuery(c)),slot=l?.leadPurchaseSlots?.[c._id];
  if(slot?.attempt!==c.attempt||slot.state!=='held')throw Error('Reservation no longer held');
  const valid=Number.isSafeInteger(p.credits)&&p.credits>=0;
  if(!valid)throw Error('Invalid credit balance requires review');
  const autoOk=c.mode!=='auto'||await matchesAuto(D,p,l,c.cost),accepted=p.credits>=c.cost&&autoOk;
  const marker={claimId:c._id,cost:c.cost,bonus:c.bonus,state:accepted?'accepted':'rejected',reason:accepted?null:autoOk?'insufficient':'auto_preference_changed',before:p.credits,after:p.credits-(accepted?c.cost-c.bonus:0),at:new Date()};
  const autoGuard=c.mode==='auto'?{autoMatch:p.autoMatch??{$exists:false},qualifications:p.qualifications??{$exists:false},taxonomyVersion:p.taxonomyVersion??{$exists:false},lat:p.lat??{$exists:false},lng:p.lng??{$exists:false}}:{};
  const r=await pcol.updateOne({...profileQuery(c),credits:p.credits,[path]:{$exists:false},...autoGuard},{$set:{[path]:marker},...(accepted?{$inc:{credits:-(c.cost-c.bonus)}}:{})});
  if(r.modifiedCount===1)return marker;
 }
 throw Error('Balance contention; retry');
}
async function finalizeSlot(D,c,accepted,reason){
 const leads=D.collection('leads'),path='leadPurchaseSlots.'+c._id;
 for(let i=0;i<40;i++){
  const l=await leads.findOne(leadQuery(c));if(!l)throw Error('Lead missing');
  const {buyers,slots,held}=leadState(l),s=slots[c._id];
  if(s?.attempt!==c.attempt)throw Error('Stale lead slot');
  if(s.state===(accepted?'committed':'rejected'))return s;
  if(s.state!=='held')throw Error('Reservation conflict');
  if(accepted&&(!active.includes(l.status)||buyers.length>=5||buyers.includes(c.proId)))throw Error('Reserved lead cannot be unlocked; review required');
  const now=new Date(),cap=Math.min(c.cap,leadCap(await D.collection('lead_scores').findOne({leadId:c.leadId})));
  const next={...s,state:accepted?'committed':'rejected',reason,at:now};
  const patch={[path]:next,leadPurchaseHeldCount:held.length-1};
  if(accepted){
   patch.revealedBy=[...buyers,c.proId];patch.status=patch.revealedBy.length>=cap?'closed':'revealed';
   // Existing reserved buyers may still complete if a lower score cap closes the pool.
   if(patch.status==='closed'&&held.length>1)patch.status='revealed';
   if(patch.status==='closed')patch.closedAt=now;
   if(c.mode==='auto')patch.autoMatched=true;
  }
  const r=await leads.updateOne(guard(l),{$set:patch,$inc:{leadPurchaseVersion:1}});
  if(r.modifiedCount===1)return next;
 }
 throw Error('Lead completion contention; retry');
}
function rejected(reason){return conflict(reason==='insufficient'?402:reason==='lead_unavailable'?410:409,reason);}
async function result(D,c){
 const l=await D.collection('leads').findOne(leadQuery(c)),p=await D.collection('pro_profiles').findOne(profileQuery(c));
 if(!p||!l||!l.revealedBy?.includes(c.proId)||l.leadPurchaseSlots?.[c._id]?.state!=='committed'||l.leadPurchaseSlots[c._id].attempt!==c.attempt)throw Error('Completed purchase evidence missing');
 return {status:200,lead:l,pro:p,cap:c.cap,claimId:c._id};
}
export async function completeLeadPurchase(D,c){
 validate(c);
 const claims=D.collection('lead_purchase_claims');
 const fresh=await claims.findOne({_id:c._id});
 if(!fresh||fresh.attempt!==c.attempt)throw Error('Stale purchase attempt');
 if(fresh.state==='completed')return result(D,fresh);
 if(fresh.state==='rejected')return rejected(fresh.reason);
 if(fresh.state!=='pending')throw Error('Invalid purchase state');
 let slot=await reserve(D,c);
 if(slot.state==='rejected'){await claims.updateOne(bind(c),{$set:{state:'rejected',reason:slot.reason,completedAt:new Date()}});return rejected(slot.reason);}
 const mark=await debit(D,c);
 if(mark.state==='rejected'){
  slot=await finalizeSlot(D,c,false,mark.reason);
  await claims.updateOne(bind(c),{$set:{state:'rejected',reason:mark.reason,completedAt:new Date()}});return rejected(mark.reason);
 }
 const id='lead-purchase:'+c._id, type=c.mode==='auto'?'auto_reveal':'reveal';
 await once(D,'credits_transactions',id,{id,proId:c.proId,leadId:c.leadId,amount:-c.cost,type,status:'paid',purchaseAttempt:c.attempt,createdAt:mark.at},['proId','leadId','amount','type','purchaseAttempt']);
 if(c.bonus)await once(D,'credits_transactions',id+':bonus',{id:id+':bonus',proId:c.proId,leadId:c.leadId,amount:c.bonus,type:'auto_match_bonus',status:'paid',purchaseAttempt:c.attempt,createdAt:mark.at},['proId','leadId','amount','type','purchaseAttempt']);
 slot=await finalizeSlot(D,c,true,null);
 await D.collection('credits_transactions').updateOne({_id:id,purchaseAttempt:c.attempt},{$set:{revealedAt:slot.at}});
 await once(D,'notifications',id+':notice',{id:id+':notice',userId:c.userId,type:c.mode==='auto'?'lead_auto_matched':'lead_revealed',title:c.mode==='auto'?'Auto-matched lead!':'Lead contact unlocked',body:'Your lead contact purchase is recorded. View the lead in your dashboard.',link:'/pro/dashboard?tab=leads',read:false,createdAt:slot.at},['userId','type']);
 const intent=matchEmailIntent(fresh,slot.at);
 await claims.updateOne(bind(c),{$set:{...(intent?{communicationEmailIntent:intent}:{}),state:'completed',completedAt:slot.at,guaranteeDueAt:new Date(+slot.at+delay)},$unset:{nextAttemptAt:1,lastError:1}});
 return result(D,c);
}
// Server-only entry point. The caller authenticates manual purchases; automatic
// purchases use a server-selected profile and recheck its matching preference.
export async function purchaseLead(D,profile,leadId,mode='manual'){
 if(!validId(profile?.id)||!validId(profile?.userId)||!validId(leadId)||!['manual','auto'].includes(mode))return conflict(400,'Invalid purchase');
 const p=await single(D,'pro_profiles',{id:profile.id}),l=await single(D,'leads',{id:leadId});
 if(!p||p.userId!==profile.userId||!l||(profile._id!=null&&String(profile._id)!==String(p._id)))return conflict(404,'Purchase account or lead not found');
 const id=key(leadId,p.id),claims=D.collection('lead_purchase_claims');
 let claim=await claims.findOne({_id:id});
 if(claim&&claim.userId!==p.userId)return conflict(409,'Purchase ownership requires review');
 if(claim?.state==='pending'||claim?.state==='completed'){const r=await completeLeadPurchase(D,claim);return claim.state==='completed'&&r.status===200?{...r,alreadyRevealed:true}:r;}
 if(l.revealedBy?.includes(p.id))return {status:200,lead:l,pro:p,cap:leadCap(await D.collection('lead_scores').findOne({leadId})),alreadyRevealed:true};
 if(!available(l,new Date())||(l.guestVerification&&l.guestVerification.state!=='verified'))return conflict(410,'Lead unavailable');
 const score=await D.collection('lead_scores').findOne({leadId}),cap=leadCap(score);
 const {buyers,held}=leadState(l);
 if(buyers.length+held.length>=cap)return conflict(409,'Lead purchase capacity reached');
 const settings=await D.collection('settings').findOne({id:'global'}),svc=l.serviceId?await D.collection('services').findOne({id:l.serviceId}):null;
 const cost=l.creditCost??svc?.creditCost??settings?.leadCost??5;
 if(!Number.isSafeInteger(cost)||cost<=0||cost>100000)return conflict(409,'Invalid lead price; review required');
 if(!Number.isSafeInteger(p.credits)||p.credits<cost)return conflict(402,'Not enough whole-number credits');
 if(mode==='auto'&&!await matchesAuto(D,p,l,cost))return conflict(409,'Automatic match preference changed');
 if(await D.collection('credits_transactions').findOne({leadId,proId:p.id,type:{$in:['reveal','auto_reveal']}})){
  claim=await claims.findOne({_id:id});
  if(claim?.state==='pending'||claim?.state==='completed')return completeLeadPurchase(D,claim);
  return conflict(409,'Historical purchase requires review');
 }
 const recipient=mode==='auto'?await single(D,'users',{id:p.userId}):null;
 const proposed={emailMatchUserDocumentId:recipient?._id!=null&&recipient.role==='pro'?recipient._id:null,version:1,state:'pending',attempt:randomUUID(),previousAttempt:claim?.attempt??null,leadId,proId:p.id,userId:p.userId,leadRecordId:l._id,profileRecordId:p._id,cost,bonus:mode==='auto'?Math.round(cost/10):0,cap,mode,createdAt:new Date()};
 if(claim){
  if(claim.state!=='rejected')return conflict(409,'Purchase requires review');
  await claims.updateOne({_id:id,state:'rejected',attempt:claim.attempt},{$set:proposed,$unset:{completedAt:1,reason:1,nextAttemptAt:1,lastError:1}});
 }else{try{await claims.insertOne({_id:id,...proposed});}catch(e){if(e.code!==11000)throw e;}}
 claim=await claims.findOne({_id:id});
 if(!claim||claim.userId!==p.userId)throw Error('Purchase identity conflict');
 return completeLeadPurchase(D,claim);
}
export async function reconcileLeadPurchases(D,evaluate){
 const claims=D.collection('lead_purchase_claims'),now=new Date();
 const rows=await claims.find({state:'pending',$or:[{nextAttemptAt:{$exists:false}},{nextAttemptAt:{$lte:now}}]}).sort({createdAt:1}).limit(25).toArray();
 for(const c of rows){try{await completeLeadPurchase(D,c);}catch{await claims.updateOne(bind(c),{$set:{nextAttemptAt:new Date(+now+300000),lastError:'reconciliation_required'},$inc:{attempts:1}});}}
 if(!evaluate)return;
 const due=await claims.find({state:'completed',guaranteeDueAt:{$lte:now},guaranteeEvaluatedAt:{$exists:false},$or:[{nextGuaranteeAt:{$exists:false}},{nextGuaranteeAt:{$lte:now}}]}).sort({guaranteeDueAt:1}).limit(25).toArray();
 for(const c of due){try{
  const r=await evaluate(D,{leadId:c.leadId,proId:c.proId});
  if(r?.processed||(r?.skipped&&!r?.reason))await claims.updateOne({_id:c._id,attempt:c.attempt,state:'completed'},{$set:{guaranteeEvaluatedAt:new Date()}});
  else throw Error('Guarantee deferred');
 }catch{await claims.updateOne({_id:c._id,attempt:c.attempt,state:'completed'},{$set:{nextGuaranteeAt:new Date(+now+300000)}});}}
}
