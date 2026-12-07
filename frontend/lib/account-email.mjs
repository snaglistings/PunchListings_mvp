import {createHash,randomUUID} from 'node:crypto';
import {assertRuntime} from './build-safety.mjs';
import {uniqueIdentity} from './document-workflow.mjs';
import {uniqueProfile} from './core-integrity.mjs';
import {contactVerified} from './account-verification.mjs';
import {drainOutbox} from './transactional-outbox.mjs';
const same=(a,b)=>a!=null&&b!=null&&(a===b||typeof a.equals==='function'&&a.equals(b));
const active=u=>u&&u._id!=null&&(u.status==null||u.status==='active');
const valid=v=>typeof v==='string'&&v.length>0&&v.length<=255;
const boundEmail=u=>contactVerified(u,'email')&&u.verifiedEmailDestination===u.email&&!!u.verifiedEmailAt&&typeof u.email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email)&&!/[\r\n]/.test(u.email);
const names=['welcome-homeowner','welcome-pro','security-alert','low-credit-balance'];
const key=(name,id,revision)=>createHash('sha256').update(JSON.stringify([name,id,revision])).digest('hex');
const pathFor=(name,role)=>name==='low-credit-balance'?'/pro/wallet':name==='security-alert'?'/forgot-password':role==='pro'?'/pro/dashboard':'/client/dashboard';
export function lowCreditThreshold(env=process.env){const raw=env.LOW_CREDIT_EMAIL_THRESHOLD;return typeof raw==='string'&&/^(0|[1-9]\d{0,5})$/.test(raw)?Number(raw):null;}
export function accountDeliveryEnabled(env=process.env){
 if(env.APP_ENV!=='production'||env.NODE_ENV!=='production'||env.TRANSACTIONAL_EMAIL_ENABLED!=='true'||env.ACCOUNT_EMAIL_ENABLED!=='true'||!env.RESEND_API_KEY||!env.RESEND_FROM_EMAIL)return false;
 try{const u=new URL(env.APP_ORIGIN);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
}
async function insertEvent(D,event){
 const c=D.collection('email_outbox'),now=new Date();
 try{await c.updateOne({_id:event._id},{$setOnInsert:{...event,status:'pending',attempts:0,createdAt:now,nextAt:now}},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
 const saved=await c.findOne({_id:event._id});
 if(!saved||!Object.keys(event).every(k=>k.endsWith('DocumentId')?same(event[k],saved[k]):saved[k]===event[k]))throw Error('Account outbox identity conflict');
}
const intentFields={welcome:['welcomeEmailIntent','welcomeEmailPending','welcomeEmailNextAt'],security:['securityEmailIntent','securityEmailPending','securityEmailNextAt']};
export async function recordAccountEmail(D,candidate,kind){
 assertRuntime('Account email recovery');
 const fields=intentFields[kind];if(!fields)throw Error('Unknown account event');
 const [field,pending,next]=fields,u=await uniqueIdentity(D,'users','id',candidate?.id),e=u?.[field];
 if(!active(u)||!same(u._id,candidate._id)||e?.version!==1||!valid(e.revision)||e.destination!==u.email||e.role!==u.role||!(e.at instanceof Date)||!boundEmail(u))throw Error('Account event identity not eligible');
 if(kind==='welcome'&&(!['client','pro'].includes(u.role)||e.revision!==u.id))throw Error('Welcome identity invalid');
 if(kind==='security'&&(String(u.tokenVersion)!==e.revision||!(u.passwordChangedAt instanceof Date)||+u.passwordChangedAt!==+e.at))throw Error('Security event superseded');
 const name=kind==='security'?'security-alert':u.role==='pro'?'welcome-pro':'welcome-homeowner';
 await insertEvent(D,{_id:key(name,u.id,e.revision),name,accountEventVersion:1,eventId:u.id,revision:e.revision,userId:u.id,userDocumentId:u._id,role:u.role,path:pathFor(name,u.role)});
 const r=await D.collection('users').updateOne({_id:u._id,id:u.id,email:u.email,role:u.role,[field+'.revision']:e.revision},{$set:{[pending]:false},$unset:{[next]:1}});
 if(r.matchedCount!==1)throw Error('Account outbox acknowledgement conflict');
}
// Only observe balances; never debit, grant or change a financial record.
export async function observeLowCredit(D,candidate,threshold,now=new Date()){
 assertRuntime('Low credit observation');
 if(!Number.isSafeInteger(threshold)||threshold<0||threshold>999999)throw Error('Explicit low-credit threshold required');
 const p=await uniqueProfile(D,candidate?.id,candidate?.userId);
 if(!p||!same(p._id,candidate._id)||!Number.isSafeInteger(p.credits)||p.credits<0)return false;
 const u=await uniqueIdentity(D,'users','id',p.userId);
 if(!active(u)||u.role!=='pro'||!boundEmail(u)||u.emailPreferences?.['low-credit-balance']!==true)return false;
 const prev=p.lowCreditEmailState,low=p.credits<=threshold;
 if(prev?.version===1&&prev.low===low&&prev.threshold===threshold&&same(prev.userDocumentId,u._id))return false;
 if(!low&&!prev)return false;
 const state={version:1,low,threshold,revision:randomUUID(),userDocumentId:u._id,at:now,pending:low};
 const r=await D.collection('pro_profiles').updateOne({_id:p._id,id:p.id,userId:p.userId,credits:p.credits,lowCreditEmailState:prev??{$exists:false}},{$set:{lowCreditEmailState:state}});
 return r.matchedCount===1;
}
export async function recordLowCreditEmail(D,candidate,threshold){
 assertRuntime('Low credit email recovery');
 const p=await uniqueProfile(D,candidate?.id,candidate?.userId),e=p?.lowCreditEmailState,u=p?await uniqueIdentity(D,'users','id',p.userId):null;
 if(!p||!same(p._id,candidate._id)||e?.version!==1||!e.low||!valid(e.revision)||e.threshold!==threshold||!Number.isSafeInteger(p.credits)||p.credits<0||p.credits>threshold||!active(u)||u.role!=='pro'||!same(u._id,e.userDocumentId)||!boundEmail(u)||u.emailPreferences?.['low-credit-balance']!==true)throw Error('Low credit event not eligible');
 const name='low-credit-balance';await insertEvent(D,{_id:key(name,p.id,e.revision),name,accountEventVersion:1,eventId:p.id,revision:e.revision,userId:u.id,userDocumentId:u._id,profileDocumentId:p._id,role:'pro',path:pathFor(name,'pro')});
 const r=await D.collection('pro_profiles').updateOne({_id:p._id,id:p.id,userId:p.userId,'lowCreditEmailState.revision':e.revision},{$set:{'lowCreditEmailState.pending':false},$unset:{'lowCreditEmailState.nextAt':1}});
 if(r.matchedCount!==1)throw Error('Low credit acknowledgement conflict');
}
export async function recoverAccountEmails(D,threshold,limit=10){
 assertRuntime('Account email recovery');if(!Number.isSafeInteger(limit)||limit<1||limit>25)throw Error('Invalid limit');
 let n=0;const now=new Date(),users=D.collection('users');
 for(const [kind,[field,pending,next]] of Object.entries(intentFields)){
  const rows=await users.find({[pending]:true,verifiedEmail:true,$or:[{[next]:{$exists:false}},{[next]:{$lte:now}}]}).sort({createdAt:1}).limit(limit).toArray();
  for(const u of rows){try{await recordAccountEmail(D,u,kind);n++;}catch{await users.updateOne({_id:u._id,id:u.id,[field+'.revision']:u[field]?.revision,[pending]:true},{$set:{[next]:new Date(+now+300000)}});}}
 }
 if(threshold===null)return n;
 const c=D.collection('pro_profiles');
 // A stable keyset cursor is stored only in process; the bounded scan checks a
 // page each call and wraps. Invalid/opted-out profiles cannot block later pages.
 const observed=await c.find({... (scanAfter==null?{}:{_id:{$gt:scanAfter}})}).sort({_id:1}).limit(limit).toArray();
 scanAfter=observed.length===limit?observed[observed.length-1]._id:null;
 for(const p of observed)await observeLowCredit(D,p,threshold,now);
 const rows=await c.find({'lowCreditEmailState.pending':true,'lowCreditEmailState.threshold':threshold,$or:[{'lowCreditEmailState.nextAt':{$exists:false}},{'lowCreditEmailState.nextAt':{$lte:now}}]}).sort({'lowCreditEmailState.at':1}).limit(limit).toArray();
 for(const p of rows){try{await recordLowCreditEmail(D,p,threshold);n++;}catch{await c.updateOne({_id:p._id,id:p.id,'lowCreditEmailState.revision':p.lowCreditEmailState.revision,'lowCreditEmailState.pending':true},{$set:{'lowCreditEmailState.nextAt':new Date(+now+300000)}});}}
 return n;
}
let scanAfter=null;
export async function resolveAccountRecipient(D,row,threshold=null){
 if(row?.accountEventVersion!==1||!names.includes(row.name)||![row.eventId,row.revision,row.userId].every(valid)||row._id!==key(row.name,row.eventId,row.revision)||row.path!==pathFor(row.name,row.role))return null;
 const u=await uniqueIdentity(D,'users','id',row.userId);
 if(!active(u)||u.role!==row.role||!same(u._id,row.userDocumentId)||!boundEmail(u))return null;
 if(row.name==='low-credit-balance'){
  const p=await uniqueProfile(D,row.eventId,row.userId),e=p?.lowCreditEmailState;
  if(row.role!=='pro'||threshold===null||!p||!same(p._id,row.profileDocumentId)||e?.version!==1||!e.low||e.revision!==row.revision||e.threshold!==threshold||!same(e.userDocumentId,u._id)||!Number.isSafeInteger(p.credits)||p.credits<0||p.credits>threshold||u.emailPreferences?.[row.name]!==true)return null;
 }else{
  const e=row.name==='security-alert'?u.securityEmailIntent:u.welcomeEmailIntent;
  if(row.eventId!==u.id||e?.version!==1||e.revision!==row.revision||e.destination!==u.email||e.role!==u.role)return null;
  if(row.name==='security-alert'&&(String(u.tokenVersion)!==e.revision||!(u.passwordChangedAt instanceof Date)||+u.passwordChangedAt!==+e.at))return null;
  if(row.name!=='security-alert'&&(row.name!==(u.role==='pro'?'welcome-pro':'welcome-homeowner')||!['pro','client'].includes(u.role)||e.revision!==u.id))return null;
 }
 return {to:u.email};
}
export const drainAccountEmails=(D,deliver,threshold,options)=>drainOutbox(D,{name:{$in:threshold===null?names.filter(n=>n!=='low-credit-balance'):names},accountEventVersion:1},(D,row)=>resolveAccountRecipient(D,row,threshold),deliver,options);
