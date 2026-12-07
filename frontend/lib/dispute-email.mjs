import {createHash} from 'node:crypto';
import {assertRuntime} from './build-safety.mjs';
import {contactVerified} from './account-verification.mjs';
import {uniqueProfile} from './core-integrity.mjs';
import {drainOutbox} from './transactional-outbox.mjs';
const valid=v=>typeof v==='string'&&v.length>0&&v.length<=255;
const same=(a,b)=>a!=null&&b!=null&&(a===b||typeof a.equals==='function'&&a.equals(b));
const one=async(D,n,q)=>{const rows=await D.collection(n).find(q).limit(2).toArray();return rows.length===1?rows[0]:null;};
const names=['dispute-opened','dispute-resolved'];
export const disputeEventKey=(name,disputeId,eventId,userId)=>createHash('sha256').update(JSON.stringify([name,disputeId,eventId,userId])).digest('hex');
export function disputeDeliveryEnabled(env=process.env){
 if(env.APP_ENV!=='production'||env.NODE_ENV!=='production'||env.TRANSACTIONAL_EMAIL_ENABLED!=='true'||env.DISPUTE_EMAIL_ENABLED!=='true'||!env.RESEND_API_KEY||!env.RESEND_FROM_EMAIL)return false;
 try{const u=new URL(env.APP_ORIGIN);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
}
async function source(D,id,docId){
 const d=await one(D,'disputes',{id});
 if(!d||!same(d._id,docId)||d.disputeEmailVersion!==1||!valid(d.clientId)||!valid(d.proId)||!valid(d.disputeEmailProUserId)||d.clientId===d.disputeEmailProUserId)return null;
 const p=await uniqueProfile(D,d.proId);
 if(!p||p.id!==d.proId||p.userId!==d.disputeEmailProUserId||!same(p._id,d.disputeEmailProfileId))return null;
 return d;
}
function eventOf(d,id){
 const rows=(Array.isArray(d.disputeEmailEvents)?d.disputeEmailEvents:[]).filter(x=>x.id===id&&names.includes(x.name)&&x.at instanceof Date);
 return rows.length===1?rows[0]:null;
}
export async function recordDisputeEvent(D,candidate,eventId){
 assertRuntime('Dispute email intent recovery');
 if(!valid(candidate?.id)||!valid(eventId))throw Error('Invalid dispute event');
 const d=await source(D,candidate.id,candidate._id),e=d&&eventOf(d,eventId);
 if(!e)throw Error('Dispute notification identity conflict');
 const c=D.collection('email_outbox');
 for(const [userId,role] of [[d.clientId,'client'],[d.disputeEmailProUserId,'pro']]){
  const id=disputeEventKey(e.name,d.id,e.id,userId),event={name:e.name,eventId:e.id,disputeId:d.id,userId,recipientRole:role,path:'/dispute/'+encodeURIComponent(d.id),disputeEventVersion:1,disputeDocumentId:d._id};
  const now=new Date();
  try{await c.updateOne({_id:id},{$setOnInsert:{...event,status:'pending',attempts:0,createdAt:now,nextAt:now}},{upsert:true});}catch(err){if(err.code!==11000)throw err;}
  const saved=await c.findOne({_id:id});
  if(!saved||!same(saved.disputeDocumentId,d._id)||Object.keys(event).filter(k=>k!=='disputeDocumentId').some(k=>saved[k]!==event[k]))throw Error('Dispute outbox conflict');
 }
 const result=await D.collection('disputes').updateOne({_id:d._id,id:d.id,clientId:d.clientId,proId:d.proId,disputeEmailVersion:1,disputeEmailProUserId:d.disputeEmailProUserId,disputeEmailProfileId:d.disputeEmailProfileId,'disputeEmailEvents.id':e.id},{$set:{'disputeEmailEvents.$[event].recordedAt':new Date()}},{arrayFilters:[{'event.id':e.id,'event.name':e.name}]});
 if(result.matchedCount!==1)throw Error('Dispute source acknowledgement conflict');
}
export async function recoverDisputeEmails(D,limit=10){
 assertRuntime('Dispute email recovery');
 if(!Number.isSafeInteger(limit)||limit<1||limit>25)throw Error('Invalid recovery limit');
 const c=D.collection('disputes'),now=new Date();
 const rows=await c.find({disputeEmailVersion:1,disputeEmailEvents:{$elemMatch:{recordedAt:{$exists:false},$or:[{nextAt:{$exists:false}},{nextAt:{$lte:now}}]}}}).sort({createdAt:1}).limit(limit).toArray();
 let recorded=0;
 for(const d of rows)for(const e of (d.disputeEmailEvents||[]).filter(e=>!e.recordedAt&&(!e.nextAt||e.nextAt<=now)).slice(0,10)){
  try{await recordDisputeEvent(D,d,e.id);recorded++;}
  catch{await c.updateOne({_id:d._id,disputeEmailVersion:1},{$set:{'disputeEmailEvents.$[event].nextAt':new Date(+now+300000),'disputeEmailEvents.$[event].error':'reconciliation_required'}},{arrayFilters:[{'event.id':e.id,'event.recordedAt':{$exists:false}}]});}
 }
 return recorded;
}
export async function resolveDisputeRecipient(D,row){
 if(row?.disputeEventVersion!==1||!names.includes(row.name)||!valid(row.disputeId)||!valid(row.eventId)||!valid(row.userId)||row.path!=='/dispute/'+encodeURIComponent(row.disputeId)||row._id!==disputeEventKey(row.name,row.disputeId,row.eventId,row.userId))return null;
 const d=await source(D,row.disputeId,row.disputeDocumentId),e=d&&eventOf(d,row.eventId);
 if(!e||e.name!==row.name)return null;
 const role=row.userId===d.clientId?'client':row.userId===d.disputeEmailProUserId?'pro':null;
 if(!role||role!==row.recipientRole)return null;
 const u=await one(D,'users',{id:row.userId});
 if(!u||u.role!==role||(u.status!=null&&u.status!=='active')||!contactVerified(u,'email')||u.emailPreferences?.[row.name]!==true||typeof u.email!=='string'||!/^\S+@\S+\.\S+$/.test(u.email)||/[\r\n]/.test(u.email))return null;
 return {to:u.email};
}
export const drainDisputeEmails=(D,deliver,options)=>drainOutbox(D,{name:{$in:names},disputeEventVersion:1},resolveDisputeRecipient,deliver,options);
