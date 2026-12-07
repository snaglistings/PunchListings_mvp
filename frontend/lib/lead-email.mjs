import {createHash} from 'node:crypto';
import {assertRuntime} from './build-safety.mjs';
import {uniqueProfile} from './core-integrity.mjs';
import {contactVerified} from './account-verification.mjs';
import {loadCatalog,classifyLead,validateQualifications,matchesQualifications} from './trade-catalog.mjs';
import {verifiedGuestEmail} from './guest-lead-verification.mjs';
import {drainOutbox} from './transactional-outbox.mjs';
const active=['active','new','revealed'],valid=v=>typeof v==='string'&&v.length>0&&v.length<=255;
const same=(a,b)=>a!=null&&b!=null&&(a===b||typeof a.equals==='function'&&a.equals(b));
const one=async(D,n,q)=>{const rows=await D.collection(n).find(q).limit(2).toArray();return rows.length===1?rows[0]:null;};
const names=['job-posted','new-job-alert'];
export const leadEventKey=(id,userId)=>createHash('sha256').update(JSON.stringify(['lead-published',id,userId])).digest('hex');
export async function snapshotLeadRecipients(D,l){
 const catalog=await loadCatalog(D),classification=classifyLead(l,catalog),out=[];
 if(valid(l.clientId))out.push({userId:l.clientId,role:'client',name:'job-posted'});
 const candidates=await D.collection('pro_profiles').find({taxonomyVersion:1,'qualifications.tradeId':classification.tradeId}).sort({id:1}).limit(20).toArray();
 for(const p of candidates){
  if(!valid(p.userId)||out.some(x=>x.userId===p.userId))continue;
  const current=await uniqueProfile(D,p.id);
  if(!current||!same(current._id,p._id)||current.id!==p.id||current.taxonomyVersion!==1)continue;
  try{validateQualifications(current.qualifications,catalog);if(matchesQualifications(current,classification))out.push({userId:p.userId,role:'pro',name:'new-job-alert',profileId:p.id,profileDocumentId:p._id});}catch{}
 }
 return out;
}
export function leadDeliveryEnabled(env=process.env){
 if(env.APP_ENV!=='production'||env.NODE_ENV!=='production'||env.TRANSACTIONAL_EMAIL_ENABLED!=='true'||env.LEAD_EMAIL_ENABLED!=='true'||!env.RESEND_API_KEY||!env.RESEND_FROM_EMAIL)return false;
 try{const u=new URL(env.APP_ORIGIN);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
}
const published=l=>l?.leadEmailIntentVersion===1&&l.leadPublishedAt instanceof Date&&Array.isArray(l.leadEmailRecipients)&&(valid(l.clientId)||verifiedGuestEmail(l));
const pathFor=role=>role==='client'?'/client/dashboard?tab=jobs':'/pro/dashboard?tab=leads';
export async function recordLeadEmails(D,candidate){
 assertRuntime('Lead email recovery');
 if(!valid(candidate?.id))throw Error('Invalid lead intent');
 const l=await one(D,'leads',{id:candidate.id});
 if(!l||!same(l._id,candidate._id)||!published(l))throw Error('Lead identity conflict');
 const c=D.collection('email_outbox');
 for(const rec of l.leadEmailRecipients){
  if(!valid(rec.userId)||!names.includes(rec.name)||!['client','pro'].includes(rec.role))throw Error('Invalid lead recipient');
  const id=leadEventKey(l.id,rec.userId),event={name:rec.name,eventId:l.id,userId:rec.userId,recipientRole:rec.role,path:pathFor(rec.role),leadEventVersion:1,leadDocumentId:l._id,profileId:rec.profileId??null,profileDocumentId:rec.profileDocumentId??null};
  const now=new Date();
  try{await c.updateOne({_id:id},{$setOnInsert:{...event,status:'pending',attempts:0,createdAt:now,nextAt:now}},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
  const saved=await c.findOne({_id:id});
  if(!saved||!same(saved.leadDocumentId,l._id)||Object.keys(event).filter(k=>!['leadDocumentId','profileDocumentId'].includes(k)).some(k=>saved[k]!==event[k])||(event.profileDocumentId==null?saved.profileDocumentId!=null:!same(saved.profileDocumentId,event.profileDocumentId)))throw Error('Lead email event conflict');
 }
 const result=await D.collection('leads').updateOne({_id:l._id,id:l.id,clientId:l.clientId,leadEmailIntentVersion:1,leadPublishedAt:l.leadPublishedAt},{$set:{leadEmailRecordedAt:new Date()},$unset:{leadEmailNextAt:1,leadEmailError:1}});
 if(result.matchedCount!==1)throw Error('Lead email acknowledgement conflict');
}
export async function recoverLeadEmails(D,limit=10){
 assertRuntime('Lead email recovery');if(!Number.isSafeInteger(limit)||limit<1||limit>25)throw Error('Invalid limit');
 const c=D.collection('leads'),now=new Date(),rows=await c.find({leadEmailIntentVersion:1,leadEmailRecordedAt:{$exists:false},$or:[{leadEmailNextAt:{$exists:false}},{leadEmailNextAt:{$lte:now}}]}).sort({leadPublishedAt:1}).limit(limit).toArray();
 let recorded=0;for(const l of rows){try{await recordLeadEmails(D,l);recorded++;}catch{await c.updateOne({_id:l._id,leadEmailIntentVersion:1,leadEmailRecordedAt:{$exists:false}},{$set:{leadEmailNextAt:new Date(+now+300000),leadEmailError:'reconciliation_required'}});}}return recorded;
}
export async function resolveLeadRecipient(D,row){
 if(row?.leadEventVersion!==1||!valid(row.eventId)||!valid(row.userId)||!names.includes(row.name)||row._id!==leadEventKey(row.eventId,row.userId)||row.path!==pathFor(row.recipientRole))return null;
 const l=await one(D,'leads',{id:row.eventId});
 if(!l||!same(l._id,row.leadDocumentId)||!published(l)||!active.includes(l.status)||l.expiresAt instanceof Date&&l.expiresAt<=new Date())return null;
 const entries=l.leadEmailRecipients.filter(x=>x.userId===row.userId);
 const rec=entries[0];if(entries.length!==1||rec.name!==row.name||rec.role!==row.recipientRole)return null;
 if(rec.role==='client'){if(rec.name!=='job-posted'||l.clientId!==rec.userId)return null;}
 else if(rec.role==='pro'){
  if(rec.name!=='new-job-alert'||rec.profileId!==row.profileId||!same(rec.profileDocumentId,row.profileDocumentId))return null;
  const p=await uniqueProfile(D,rec.profileId);
  if(!p||p.id!==rec.profileId||p.userId!==rec.userId||!same(p._id,rec.profileDocumentId)||p.taxonomyVersion!==1)return null;
  try{const c=await loadCatalog(D);validateQualifications(p.qualifications,c);if(!matchesQualifications(p,classifyLead(l,c)))return null;}catch{return null;}
 }else return null;
 const u=await one(D,'users',{id:row.userId});
 if(!u||u.role!==rec.role||(u.status!=null&&u.status!=='active')||!contactVerified(u,'email')||u.emailPreferences?.[row.name]!==true||typeof u.email!=='string'||!/^\S+@\S+\.\S+$/.test(u.email)||/[\r\n]/.test(u.email))return null;
 return {to:u.email};
}
export const drainLeadEmails=(D,deliver,options)=>drainOutbox(D,{name:{$in:names},leadEventVersion:1},resolveLeadRecipient,deliver,options);
