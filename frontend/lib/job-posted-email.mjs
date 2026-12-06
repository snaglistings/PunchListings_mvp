import {createHash} from 'node:crypto';
import {assertRuntime} from './build-safety.mjs';
import {contactVerified} from './account-verification.mjs';
import {drainOutbox} from './transactional-outbox.mjs';
const valid=v=>typeof v==='string'&&v.length>0&&v.length<=255;
const same=(a,b)=>a!=null&&b!=null&&(a===b||typeof a.equals==='function'&&a.equals(b));
const one=async(D,name,q)=>{const a=await D.collection(name).find(q).limit(2).toArray();return a.length===1?a[0]:null;};
export const jobPostedKey=(id,owner)=>createHash('sha256').update(JSON.stringify(['job-posted',id,owner])).digest('hex');
export function jobPostedDeliveryEnabled(env=process.env){
 if(env.APP_ENV!=='production'||env.NODE_ENV!=='production'||env.TRANSACTIONAL_EMAIL_ENABLED!=='true'||env.JOB_POSTED_EMAIL_ENABLED!=='true'||!env.RESEND_API_KEY||!env.RESEND_FROM_EMAIL)return false;
 try{const u=new URL(env.APP_ORIGIN);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
}
export async function recordJobPosted(D,candidate){
 assertRuntime('Job notification intent recovery');
 if(!valid(candidate?.id)||candidate._id==null)throw Error('Invalid job identity');
 const j=await one(D,'jobs',{id:candidate.id});
 if(!j||!same(j._id,candidate._id)||j.jobPostedIntentVersion!==1||!valid(j.clientId)||j.jobPostedOwnerId!==j.clientId)throw Error('Job notification identity conflict');
 const id=jobPostedKey(j.id,j.clientId),event={name:'job-posted',eventId:j.id,userId:j.clientId,path:'/client/dashboard?tab=jobs',jobEventVersion:1,jobDocumentId:j._id};
 const outbox=D.collection('email_outbox'),now=new Date();
 try{await outbox.updateOne({_id:id},{$setOnInsert:{...event,status:'pending',attempts:0,createdAt:now,nextAt:now}},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
 const saved=await outbox.findOne({_id:id});
 if(!saved||!same(saved.jobDocumentId,j._id)||Object.keys(event).filter(k=>k!=='jobDocumentId').some(k=>saved[k]!==event[k]))throw Error('Job email identity conflict');
 const changed=await D.collection('jobs').updateOne({_id:j._id,id:j.id,clientId:j.clientId,jobPostedOwnerId:j.clientId,jobPostedIntentVersion:1,$or:[{jobPostedOutboxId:{$exists:false}},{jobPostedOutboxId:id}]},{$set:{jobPostedOutboxId:id,jobPostedOutboxRecordedAt:now},$unset:{jobPostedOutboxNextAt:1,jobPostedOutboxError:1}});
 if(changed.matchedCount!==1)throw Error('Job notification acknowledgement conflict');
 return id;
}
export async function recoverJobPosted(D,limit=25){
 assertRuntime('Job notification recovery');
 if(!Number.isSafeInteger(limit)||limit<1||limit>25)throw Error('Invalid recovery limit');
 const c=D.collection('jobs'),now=new Date(),rows=await c.find({jobPostedIntentVersion:1,jobPostedOutboxRecordedAt:{$exists:false},$or:[{jobPostedOutboxNextAt:{$exists:false}},{jobPostedOutboxNextAt:{$lte:now}}]}).sort({createdAt:1}).limit(limit).toArray();
 let recorded=0;
 for(const j of rows){
  try{await recordJobPosted(D,j);recorded++;}
  catch{await c.updateOne({_id:j._id,jobPostedIntentVersion:1,jobPostedOutboxRecordedAt:{$exists:false}},{$set:{jobPostedOutboxError:'reconciliation_required',jobPostedOutboxNextAt:new Date(+now+300000)}});}
 }
 return recorded;
}
export async function resolveJobPostedRecipient(D,row){
 if(row?.name!=='job-posted'||row.jobEventVersion!==1||!valid(row.eventId)||!valid(row.userId)||row.path!=='/client/dashboard?tab=jobs'||row._id!==jobPostedKey(row.eventId,row.userId))return null;
 const j=await one(D,'jobs',{id:row.eventId});
 if(!j||!same(j._id,row.jobDocumentId)||j.jobPostedIntentVersion!==1||j.clientId!==row.userId||j.jobPostedOwnerId!==row.userId||(j.jobPostedOutboxId!=null&&j.jobPostedOutboxId!==row._id))return null;
 // The original job insert is the durable source intent. The subsequent
 // acknowledgement is a recovery cursor, not authorization to send. A worker
 // may consume an already validated outbox event before that cursor is written.
 const u=await one(D,'users',{id:row.userId});
 if(!u||u.role!=='client'||(u.status!=null&&u.status!=='active')||!contactVerified(u,'email')||u.emailPreferences?.['job-posted']!==true||typeof u.email!=='string'||!/^\S+@\S+\.\S+$/.test(u.email)||/[\r\n]/.test(u.email))return null;
 return {to:u.email};
}
export const drainJobPosted=(D,deliver,options)=>drainOutbox(D,{name:'job-posted',jobEventVersion:1},resolveJobPostedRecipient,deliver,options);
