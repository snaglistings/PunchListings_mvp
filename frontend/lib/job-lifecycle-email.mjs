import {createHash} from 'node:crypto';
import {uniqueProfile} from './core-integrity.mjs';
import {contactVerified} from './account-verification.mjs';
import {assertRuntime} from './build-safety.mjs';
import {drainOutbox} from './transactional-outbox.mjs';
const names=['job-hired','job-accepted','job-cancelled','job-completed','review-request'];
const valid=v=>typeof v==='string'&&v.length>0&&v.length<=255;
const same=(a,b)=>a!=null&&b!=null&&(a===b||(typeof a.equals==='function'&&a.equals(b)));
export const oneJobRecord=async(D,n,q)=>{const a=await D.collection(n).find(q).limit(2).toArray();return a.length===1?a[0]:null;};
const key=(id,name,user)=>createHash('sha256').update(JSON.stringify(['job-lifecycle',id,name,user])).digest('hex');
const pathFor=role=>role==='client'?'/client/dashboard?tab=requests':'/pro/dashboard?tab=leads';
const active=u=>u&&(u.status==null||u.status==='active');
const hired=s=>['accepted','hired'].includes(s);
const applicable=(j,e)=>e.name==='job-cancelled'?j.status==='cancelled':e.name==='job-completed'||e.name==='review-request'?j.status==='completed':['accepted','hired','in_progress','completed'].includes(j.status);
export async function prepareJobLifecycle(D,j,status,proId,now=new Date()){
 const p=valid(proId)?await uniqueProfile(D,proId):null;
 if(proId&&(!p||p.id!==proId))throw Error('Professional identity unavailable');
 const client=await oneJobRecord(D,'users',{id:j.clientId}),pro=p?await oneJobRecord(D,'users',{id:p.userId}):null;
 if(!client||client.role!=='client'||!active(client)||p&&(!pro||pro.role!=='pro'||!active(pro)))throw Error('Job participant unavailable');
 const events=[],add=(name,u)=>{if(!u)return;const id=key(j.id,name,u.id);if((j.jobLifecycleEvents??[]).some(e=>e.id===id))return;events.push({id,version:1,name,userId:u.id,userDocumentId:u._id,recipientRole:u.role,proId:p?.id??null,proDocumentId:p?._id??null,proUserId:p?.userId??null,clientId:client.id,clientDocumentId:client._id,createdAt:now});};
 if(hired(status)&&!hired(j.status)){add('job-hired',pro);add('job-accepted',client);}
 if(status==='cancelled')add('job-cancelled',pro);
 if(status==='completed'){add('job-completed',client);add('job-completed',pro);add('review-request',client);}
 return {events,pro:p};
}
export async function recordJobLifecycle(D,candidate){
 const j=await oneJobRecord(D,'jobs',{id:candidate.id});
 if(!j||!same(j._id,candidate._id)||!Number.isSafeInteger(j.jobLifecycleRevision)||!Array.isArray(j.jobLifecycleEvents))throw Error('Job lifecycle identity conflict');
 const c=D.collection('email_outbox');
 for(const e of j.jobLifecycleEvents){
  if(e.version!==1||!names.includes(e.name)||!valid(e.userId)||!['client','pro'].includes(e.recipientRole)||e.id!==key(j.id,e.name,e.userId)||e.clientId!==j.clientId)throw Error('Job lifecycle intent conflict');
  const event={name:e.name,eventId:j.id,userId:e.userId,recipientRole:e.recipientRole,path:pathFor(e.recipientRole),jobLifecycleVersion:1,jobDocumentId:j._id,userDocumentId:e.userDocumentId,clientDocumentId:e.clientDocumentId,proId:e.proId,proDocumentId:e.proDocumentId,proUserId:e.proUserId};
  const now=new Date();try{await c.updateOne({_id:e.id},{$setOnInsert:{...event,status:'pending',attempts:0,createdAt:now,nextAt:now}},{upsert:true});}catch(err){if(err.code!==11000)throw err;}
  const saved=await c.findOne({_id:e.id});if(!saved||!Object.keys(event).every(k=>k.endsWith('DocumentId')?(event[k]==null?saved[k]==null:same(event[k],saved[k])):event[k]===saved[k]))throw Error('Job lifecycle outbox conflict');
 }
 await D.collection('jobs').updateOne({_id:j._id,id:j.id,jobLifecycleRevision:j.jobLifecycleRevision},{$set:{jobLifecyclePending:false,jobLifecycleRecordedAt:new Date()},$unset:{jobLifecycleNextAt:1}});
}
export async function recoverJobLifecycle(D,limit=10){
 assertRuntime('Job lifecycle recovery');if(!Number.isSafeInteger(limit)||limit<1||limit>25)throw Error('Invalid limit');
 const c=D.collection('jobs'),now=new Date(),rows=await c.find({jobLifecyclePending:true,$or:[{jobLifecycleNextAt:{$exists:false}},{jobLifecycleNextAt:{$lte:now}}]}).sort({createdAt:1}).limit(limit).toArray();
 let n=0;for(const j of rows){try{await recordJobLifecycle(D,j);n++;}catch{await c.updateOne({_id:j._id,id:j.id,jobLifecycleRevision:j.jobLifecycleRevision,jobLifecyclePending:true},{$set:{jobLifecycleNextAt:new Date(+now+300000)}});}}return n;
}
export async function resolveJobLifecycle(D,row){
 if(row.jobLifecycleVersion!==1||!names.includes(row.name)||!valid(row.eventId)||!valid(row.userId)||row._id!==key(row.eventId,row.name,row.userId)||row.path!==pathFor(row.recipientRole))return null;
 const j=await oneJobRecord(D,'jobs',{id:row.eventId});
 if(!j||!same(j._id,row.jobDocumentId)||!applicable(j,row))return null;
 const events=j.jobLifecycleEvents?.filter(e=>e.id===row._id)||[],e=events[0];
 if(events.length!==1||e.version!==1||e.name!==row.name||e.userId!==row.userId||e.recipientRole!==row.recipientRole||e.clientId!==j.clientId||!same(e.userDocumentId,row.userDocumentId)||!same(e.clientDocumentId,row.clientDocumentId)||e.proId!==j.assignedProId||e.proId!==row.proId||e.proUserId!==row.proUserId||!same(e.proDocumentId,row.proDocumentId))return null;
 const client=await oneJobRecord(D,'users',{id:j.clientId}),p=await uniqueProfile(D,e.proId),pro=p?await oneJobRecord(D,'users',{id:p.userId}):null;
 if(!active(client)||client.role!=='client'||!same(client._id,e.clientDocumentId)||!p||!same(p._id,e.proDocumentId)||p.userId!==e.proUserId||!active(pro)||pro.role!=='pro')return null;
 const u=e.recipientRole==='client'?client:pro;
 if(u.id!==row.userId||!same(u._id,row.userDocumentId)||!contactVerified(u,'email')||u.emailPreferences?.[row.name]!==true||typeof u.email!=='string'||!/^\S+@\S+\.\S+$/.test(u.email)||/[\r\n]/.test(u.email))return null;
 return {to:u.email};
}
export const drainJobLifecycle=(D,deliver,options)=>drainOutbox(D,{name:{$in:names},jobLifecycleVersion:1},resolveJobLifecycle,deliver,options);
const subjects={'job-hired':"You've been hired on PunchListings",'job-accepted':'Your job has been accepted','job-cancelled':'Your job has been cancelled','job-completed':'Your project is complete','review-request':'How was your experience?'};
export function jobLifecycleMessage(row,origin){
 const base=new URL(origin);if(base.protocol!=='https:'||base.username||base.password||!names.includes(row.name)||row.path!==pathFor(row.recipientRole))throw Error('Invalid notification link');
 return {subject:subjects[row.name],body:subjects[row.name]+'. View the details in your account: '+new URL(row.path,base).href};
}
