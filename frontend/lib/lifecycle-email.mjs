import {createHash,randomUUID} from 'node:crypto';
import {assertRuntime} from './build-safety.mjs';
import {uniqueScheduleRecord,calendarProfessional,validDate,validTime} from './schedule-security.mjs';
import {uniqueIdentity} from './document-workflow.mjs';
import {contactVerified} from './account-verification.mjs';
import {drainOutbox} from './transactional-outbox.mjs';
const same=(a,b)=>a!=null&&b!=null&&(a===b||typeof a.equals==='function'&&a.equals(b));
const valid=v=>typeof v==='string'&&v.length>0&&v.length<=255;
const active=u=>u&&u._id!=null&&(u.status==null||u.status==='active');
const rules={
 'job-hired':{kind:'jobs',roles:['pro','client'],statuses:['accepted','hired']},
 'job-cancelled':{kind:'jobs',roles:['pro'],statuses:['cancelled']},
 'job-completed':{kind:'jobs',roles:['client','pro'],statuses:['completed']},
 'review-request':{kind:'jobs',roles:['client'],statuses:['completed']},
 'appointment-confirmed':{kind:'appointments',roles:['client','pro'],statuses:['confirmed']},
 'appointment-reminder':{kind:'appointments',roles:['client','pro'],statuses:['confirmed']}
};
const names=Object.keys(rules);
const pathFor=(kind,role)=>kind==='appointments'?(role==='pro'?'/pro/dashboard?tab=schedule':'/client/dashboard?tab=appointments'):(role==='pro'?'/pro/dashboard?tab=leads':'/client/dashboard?tab=jobs');
const key=(kind,id,revision,name,user)=>createHash('sha256').update(JSON.stringify([kind,id,revision,name,user])).digest('hex');
export function explicitAppointmentStart(date,time,value){
 if(!validDate(date)||!validTime(time)||typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(value)||!value.startsWith(date+'T'+time+':00'))return null;
 const stamp=new Date(value);return Number.isFinite(+stamp)?stamp:null;
}
async function binding(D,kind,record){
 const proId=kind==='jobs'?record.assignedProId:record.proId;
 const p=await calendarProfessional(D,proId),client=await uniqueIdentity(D,'users','id',record.clientId);
 const pro=p?await uniqueIdentity(D,'users','id',p.userId):null;
 if(!p||!active(client)||client.role!=='client'||!active(pro)||pro.role!=='pro'||pro.id===client.id)return null;
 return {proId:p.id,proDocumentId:p._id,proUserId:pro.id,proUserDocumentId:pro._id,clientId:client.id,clientDocumentId:client._id};
}
// One current intent per state. Superseding or cancelling a state invalidates
// unsent messages. Same accepted/hired transition must not generate a second hire.
export async function lifecycleIntent(D,kind,record,status,now=new Date(),startAt=null){
 assertRuntime('Lifecycle email intent');
 const eventNames=kind==='jobs'?(status==='completed'?['job-completed','review-request']:status==='cancelled'?['job-cancelled']:['accepted','hired'].includes(status)?['job-hired']:[]):kind==='appointments'&&status==='confirmed'?['appointment-confirmed',...(startAt instanceof Date&&+startAt>+now?['appointment-reminder']:[])]:[];
 if(!eventNames.length||!valid(record.id))return null;
 const b=await binding(D,kind,record);if(!b)return null;
 const previous=record.lifecycleEmailIntent;
 if(kind==='jobs'&&previous?.version===1&&previous.names?.includes('job-hired')&&eventNames.includes('job-hired')&&same(previous.proDocumentId,b.proDocumentId)&&same(previous.clientDocumentId,b.clientDocumentId)&&same(previous.proUserDocumentId,b.proUserDocumentId))return previous;
 if(kind==='appointments'&&previous?.version===1&&record.status==='confirmed'&&previous.date===record.date&&previous.startTime===record.startTime&&previous.endTime===record.endTime&&((previous.startAt==null&&startAt==null)||(previous.startAt instanceof Date&&startAt instanceof Date&&+previous.startAt===+startAt))&&same(previous.proDocumentId,b.proDocumentId)&&same(previous.clientDocumentId,b.clientDocumentId)&&same(previous.proUserDocumentId,b.proUserDocumentId))return previous;
 return {version:1,revision:randomUUID(),at:now,names:eventNames,...b,...(kind==='appointments'?{date:record.date,startTime:record.startTime,endTime:record.endTime,startAt: startAt??null}: {})};
}
async function source(D,kind,id,documentId){
 const record=await uniqueScheduleRecord(D,kind,id),e=record?.lifecycleEmailIntent;
 if(!record||!same(record._id,documentId)||e?.version!==1||!valid(e.revision)||!(e.at instanceof Date)||!Array.isArray(e.names)||!e.names.length||new Set(e.names).size!==e.names.length||e.names.some(n=>rules[n]?.kind!==kind))return null;
 const b=await binding(D,kind,record);
 if(!b||Object.keys(b).some(k=>k.endsWith('DocumentId')?!same(b[k],e[k]):b[k]!==e[k]))return null;
 if(kind==='appointments'&&(record.date!==e.date||record.startTime!==e.startTime||record.endTime!==e.endTime))return null;
 return {record,e,b};
}
const recipientForRole=(e,role)=>role==='client'?{userId:e.clientId,userDocumentId:e.clientDocumentId}:{userId:e.proUserId,userDocumentId:e.proUserDocumentId};
export async function recordLifecycleEmails(D,kind,candidate){
 assertRuntime('Lifecycle email recovery');
 const s=await source(D,kind,candidate?.id,candidate?._id);if(!s)throw Error('Lifecycle identity requires review');
 const {record,e}=s,c=D.collection('email_outbox'),now=new Date();
 for(const name of e.names){
  if(!rules[name].statuses.includes(record.status))continue;
  if(name==='appointment-reminder'&&(!(e.startAt instanceof Date)||+e.startAt<=+now))continue;
  for(const role of rules[name].roles){
   const user=recipientForRole(e,role),id=key(kind,record.id,e.revision,name,user.userId);
   const event={name,lifecycleEventVersion:1,sourceKind:kind,eventId:record.id,sourceDocumentId:record._id,revision:e.revision,role,...user,path:pathFor(kind,role)};
   const nextAt=name==='appointment-reminder'?new Date(Math.max(+now,+e.startAt-86400000)):now;
   try{await c.updateOne({_id:id},{$setOnInsert:{...event,status:'pending',attempts:0,createdAt:now,nextAt}},{upsert:true});}catch(err){if(err.code!==11000)throw err;}
   const saved=await c.findOne({_id:id});
   if(!saved||!Object.keys(event).every(k=>k.endsWith('DocumentId')?same(event[k],saved[k]):event[k]===saved[k]))throw Error('Lifecycle outbox conflict');
  }
 }
 const result=await D.collection(kind).updateOne({_id:record._id,id:record.id,'lifecycleEmailIntent.revision':e.revision},{$set:{lifecycleEmailRecordedRevision:e.revision,lifecycleEmailPending:false},$unset:{lifecycleEmailNextAt:1,lifecycleEmailError:1}});
 if(result.matchedCount!==1)throw Error('Lifecycle acknowledgement conflict');
}
export async function recoverLifecycleEmails(D,limit=10){
 assertRuntime('Lifecycle email recovery');if(!Number.isSafeInteger(limit)||limit<1||limit>25)throw Error('Invalid recovery limit');
 let n=0;for(const kind of ['jobs','appointments']){
  const c=D.collection(kind),now=new Date(),rows=await c.find({lifecycleEmailPending:true,'lifecycleEmailIntent.version':1,$or:[{lifecycleEmailNextAt:{$exists:false}},{lifecycleEmailNextAt:{$lte:now}}]}).sort({'lifecycleEmailIntent.at':1}).limit(limit).toArray();
  for(const row of rows){try{await recordLifecycleEmails(D,kind,row);n++;}catch{await c.updateOne({_id:row._id,id:row.id,'lifecycleEmailIntent.revision':row.lifecycleEmailIntent.revision,lifecycleEmailPending:true},{$set:{lifecycleEmailNextAt:new Date(+now+300000),lifecycleEmailError:'reconciliation_required'}});}}
 }return n;
}
export async function resolveLifecycleRecipient(D,row,now=new Date()){
 const rule=Object.hasOwn(rules,row?.name)?rules[row.name]:null;
 if(!rule||row.lifecycleEventVersion!==1||rule.kind!==row.sourceKind||!rule.roles.includes(row.role)||row.path!==pathFor(rule.kind,row.role)||![row.eventId,row.revision,row.userId].every(valid)||row._id!==key(rule.kind,row.eventId,row.revision,row.name,row.userId))return null;
 const s=await source(D,rule.kind,row.eventId,row.sourceDocumentId);
 if(!s||s.e.revision!==row.revision||!s.e.names.includes(row.name)||!rule.statuses.includes(s.record.status))return null;
 if(row.name==='appointment-reminder'&&(!(s.e.startAt instanceof Date)||+s.e.startAt<=+now||+s.e.startAt-86400000>+now))return null;
 if(row.name==='review-request'&&await D.collection('reviews').findOne({proId:s.e.proId,authorId:s.e.clientId}))return null;
 const expected=recipientForRole(s.e,row.role),u=await uniqueIdentity(D,'users','id',row.userId);
 if(row.userId!==expected.userId||!same(row.userDocumentId,expected.userDocumentId)||!active(u)||!same(u._id,expected.userDocumentId)||u.role!==row.role||!contactVerified(u,'email')||u.emailPreferences?.[row.name]!==true||typeof u.email!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email)||/[\r\n]/.test(u.email))return null;
 return {to:u.email};
}
export const drainLifecycleEmails=(D,deliver,options)=>drainOutbox(D,{name:{$in:names},lifecycleEventVersion:1},resolveLifecycleRecipient,deliver,options);
export function lifecycleDeliveryEnabled(env=process.env){
 if(env.APP_ENV!=='production'||env.NODE_ENV!=='production'||env.TRANSACTIONAL_EMAIL_ENABLED!=='true'||env.LIFECYCLE_EMAIL_ENABLED!=='true'||!env.RESEND_API_KEY||!env.RESEND_FROM_EMAIL)return false;
 try{const u=new URL(env.APP_ORIGIN);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
}
