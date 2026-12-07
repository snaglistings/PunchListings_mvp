import {createHash} from 'node:crypto';
import {assertRuntime} from './build-safety.mjs';
import {uniqueDocument,uniqueIdentity,recipientFor,documentProfessional} from './document-workflow.mjs';
import {contactVerified} from './account-verification.mjs';
import {drainOutbox} from './transactional-outbox.mjs';
const NAME='quote-accepted',PATH='/pro/dashboard?tab=quotes';
const same=(a,b)=>a!=null&&b!=null&&(a===b||typeof a.equals==='function'&&a.equals(b));
const key=(id,user)=>createHash('sha256').update(JSON.stringify([NAME,id,user])).digest('hex');
async function source(D,id,docId){
 const q=await uniqueDocument(D,'quotes',id),e=q?.quoteEmailIntent;
 if(!q||!same(q._id,docId)||e?.version!==1||!(e.at instanceof Date)||!(q.acceptedAt instanceof Date)||+e.at!==+q.acceptedAt||q.acceptedByRole!=='client'||q.acceptedBy!==e.clientId||q.proId!==e.proId||q.status!=='accepted')return null;
 const client=await recipientFor(D,q),p=await documentProfessional(D,q),u=await uniqueIdentity(D,'users','id',e.userId);
 if(!client||client.id!==e.clientId||!same(client._id,e.clientDocumentId)||!p||!same(p._id,e.proDocumentId)||p.userId!==e.userId||!u||!same(u._id,e.userDocumentId)||u.role!=='pro'||(u.status!=null&&u.status!=='active'))return null;
 return {q,e,u};
}
export async function recordQuoteEmail(D,candidate){
 assertRuntime('Quote email recovery');
 const s=await source(D,candidate?.id,candidate?._id);
 if(!s)throw Error('Quote identity requires review');
 const {q,e}=s,id=key(q.id,e.userId),event={name:NAME,quoteEventVersion:1,eventId:q.id,userId:e.userId,path:PATH,quoteDocumentId:q._id,recipientDocumentId:e.userDocumentId};
 const c=D.collection('email_outbox'),now=new Date();
 try{await c.updateOne({_id:id},{$setOnInsert:{...event,status:'pending',attempts:0,createdAt:now,nextAt:now}},{upsert:true});}catch(err){if(err.code!==11000)throw err;}
 const saved=await c.findOne({_id:id});
 if(!saved||!Object.keys(event).every(k=>['quoteDocumentId','recipientDocumentId'].includes(k)?same(event[k],saved[k]):event[k]===saved[k]))throw Error('Quote event conflict');
 const written=await D.collection('quotes').updateOne({_id:q._id,id:q.id,proId:e.proId,acceptedBy:e.clientId,acceptedAt:e.at,'quoteEmailIntent.version':1,'quoteEmailIntent.userId':e.userId},{$set:{quoteEmailRecordedAt:now},$unset:{quoteEmailNextAt:1,quoteEmailError:1}});
 if(written.matchedCount!==1)throw Error('Quote email acknowledgement conflict');
}
export async function recoverQuoteEmails(D,limit=10){
 assertRuntime('Quote email recovery');if(!Number.isSafeInteger(limit)||limit<1||limit>25)throw Error('Invalid limit');
 const c=D.collection('quotes'),now=new Date(),rows=await c.find({'quoteEmailIntent.version':1,quoteEmailRecordedAt:{$exists:false},$or:[{quoteEmailNextAt:{$exists:false}},{quoteEmailNextAt:{$lte:now}}]}).sort({createdAt:1}).limit(limit).toArray();let n=0;
 for(const q of rows){try{await recordQuoteEmail(D,q);n++;}catch{await c.updateOne({_id:q._id,id:q.id,'quoteEmailIntent.version':1,quoteEmailRecordedAt:{$exists:false}},{$set:{quoteEmailError:'reconciliation_required',quoteEmailNextAt:new Date(+now+300000)}});}}return n;
}
export async function resolveQuoteRecipient(D,row){
 if(row?.name!==NAME||row.quoteEventVersion!==1||typeof row.eventId!=='string'||typeof row.userId!=='string'||row.path!==PATH||row._id!==key(row.eventId,row.userId))return null;
 const s=await source(D,row.eventId,row.quoteDocumentId);
 if(!s||s.e.userId!==row.userId||!same(s.u._id,row.recipientDocumentId)||!contactVerified(s.u,'email')||s.u.emailPreferences?.[NAME]!==true||typeof s.u.email!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.u.email)||/[\r\n]/.test(s.u.email))return null;
 return {to:s.u.email};
}
export const drainQuoteEmails=(D,deliver,options)=>drainOutbox(D,{name:NAME,quoteEventVersion:1},resolveQuoteRecipient,deliver,options);
export function quoteDeliveryEnabled(env=process.env){
 if(env.APP_ENV!=='production'||env.NODE_ENV!=='production'||env.TRANSACTIONAL_EMAIL_ENABLED!=='true'||env.QUOTE_EMAIL_ENABLED!=='true'||!env.RESEND_API_KEY||!env.RESEND_FROM_EMAIL)return false;
 try{const u=new URL(env.APP_ORIGIN);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
}
