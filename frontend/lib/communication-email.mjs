import {createHash} from 'node:crypto';
import {assertRuntime} from './build-safety.mjs';
import {uniqueDocument,uniqueIdentity,recipientFor,documentProfessional} from './document-workflow.mjs';
import {oneChatRecord,chatLeadPair} from './chat-security.mjs';
import {uniqueProfile} from './core-integrity.mjs';
import {contactVerified} from './account-verification.mjs';
import {drainOutbox} from './transactional-outbox.mjs';
const rules={'quote-received':'quotes','new-message':'chat_messages','job-match':'lead_purchase_claims'};
const same=(a,b)=>a!=null&&b!=null&&(a===b||typeof a.equals==='function'&&a.equals(b));
const valid=v=>typeof v==='string'&&v.length>0&&v.length<=255;
const active=u=>u&&u._id!=null&&(u.status==null||u.status==='active');
const key=(name,id,user)=>createHash('sha256').update(JSON.stringify([name,id,user])).digest('hex');
export async function quoteReceivedIntent(D,doc,client,pro,now){
 if(doc.lastSentAt||doc.communicationEmailIntent||!active(client)||client.role!=='client'||!pro?._id)return null;
 const user=await uniqueIdentity(D,'users','id',pro.userId);
 if(!active(user)||user.role!=='pro'||user.id===client.id)return null;
 return {version:1,name:'quote-received',at:now,userId:client.id,userDocumentId:client._id,proId:pro.id,proDocumentId:pro._id,proUserId:user.id,proUserDocumentId:user._id};
}
export function messageEmailIntent(room,sender,recipient,now){
 if(!room?._id||!active(sender)||!active(recipient)||sender.id===recipient.id||!['client','pro'].includes(recipient.role)||!['client','pro'].includes(sender.role))return null;
 return {version:1,name:'new-message',at:now,userId:recipient.id,userDocumentId:recipient._id,senderId:sender.id,senderDocumentId:sender._id,roomDocumentId:room._id,roomId:room.id};
}
export function matchEmailIntent(c,now){
 if(c.mode!=='auto'||c.emailMatchUserDocumentId==null||c.profileRecordId==null||c.leadRecordId==null)return null;
 return {version:1,name:'job-match',at:now,userId:c.userId,userDocumentId:c.emailMatchUserDocumentId,attempt:c.attempt,profileRecordId:c.profileRecordId,leadRecordId:c.leadRecordId};
}
async function source(D,kind,id,documentId){
 let doc;
 if(kind==='quotes')doc=await uniqueDocument(D,kind,id);
 else if(kind==='chat_messages')doc=await oneChatRecord(D,kind,{id});
 else if(kind==='lead_purchase_claims')doc=await D.collection(kind).findOne({_id:id});
 else return null;
 const e=doc?.communicationEmailIntent;
 if(!doc||!same(doc._id,documentId)||e?.version!==1||rules[e.name]!==kind||!(e.at instanceof Date)||!valid(e.userId))return null;
 const u=await uniqueIdentity(D,'users','id',e.userId);if(!active(u)||!same(u._id,e.userDocumentId))return null;
 let path;
 if(kind==='quotes'){
  const c=await recipientFor(D,doc),p=await documentProfessional(D,doc),owner=await uniqueIdentity(D,'users','id',e.proUserId);
  if(!c||c.id!==u.id||u.role!=='client'||!same(c._id,u._id)||!p||p.id!==e.proId||!same(p._id,e.proDocumentId)||p.userId!==e.proUserId||!active(owner)||owner.role!=='pro'||!same(owner._id,e.proUserDocumentId)||!(doc.dashboardDeliveredAt instanceof Date)||+doc.dashboardDeliveredAt<+e.at||['cancelled','void','declined'].includes(doc.status)||doc.acceptedAt)return null;
  path='/client/dashboard?tab=estimates';
 }else if(kind==='chat_messages'){
  const room=await oneChatRecord(D,'chat_rooms',{id:e.roomId}),sender=await uniqueIdentity(D,'users','id',e.senderId);
  if(!room||!same(room._id,e.roomDocumentId)||doc.roomId!==room.id||doc.senderId!==e.senderId||!active(sender)||!same(sender._id,e.senderDocumentId)||doc.senderRole!==sender.role||!['client','pro'].includes(u.role)||!['client','pro'].includes(sender.role)||!Array.isArray(room.participants)||room.participants.length!==2||sender.id===u.id||!room.participants.includes(sender.id)||!room.participants.includes(u.id)||!await chatLeadPair(D,room.leadId,sender,u))return null;
  if(room.leadId&&sender.role==='pro'){const p=await uniqueProfile(D,sender.id,sender.id),l=await oneChatRecord(D,'leads',{id:room.leadId});if(!p||!l?.revealedBy?.includes(p.id))return null;}
  if(Array.isArray(doc.readBy)&&doc.readBy.includes(u.id))return null;
  path='/chat?room='+encodeURIComponent(room.id);
 }else{
  const p=await uniqueProfile(D,doc.proId,doc.userId),l=await oneChatRecord(D,'leads',{id:doc.leadId}),slot=l?.leadPurchaseSlots?.[doc._id],grant=p?.leadPurchaseGrants?.[doc.attempt];
  if(u.role!=='pro'||doc.state!=='completed'||doc.mode!=='auto'||doc.userId!==u.id||doc.attempt!==e.attempt||!same(doc.emailMatchUserDocumentId,u._id)||!p||p.id!==doc.proId||!same(p._id,e.profileRecordId)||!same(p._id,doc.profileRecordId)||!l||!same(l._id,e.leadRecordId)||!same(l._id,doc.leadRecordId)||slot?.attempt!==doc.attempt||slot.state!=='committed'||slot.proId!==p.id||slot.mode!=='auto'||grant?.state!=='accepted'||grant.claimId!==doc._id||!l.revealedBy?.includes(p.id))return null;
  path='/pro/dashboard?tab=leads';
 }
 return {doc,e,u,path};
}
export async function recordCommunicationEmail(D,kind,candidate){
 assertRuntime('Communication email recovery');
 const id=kind==='lead_purchase_claims'?candidate?._id:candidate?.id,s=await source(D,kind,id,candidate?._id);
 if(!s)throw Error('Communication identity or state requires review');
 const {doc,e,path}=s,event={name:e.name,communicationEventVersion:1,eventId:id,sourceKind:kind,sourceDocumentId:doc._id,userId:e.userId,userDocumentId:e.userDocumentId,path};
 const k=key(e.name,id,e.userId),c=D.collection('email_outbox'),now=new Date();
 try{await c.updateOne({_id:k},{$setOnInsert:{...event,status:'pending',attempts:0,createdAt:now,nextAt:now}},{upsert:true});}catch(err){if(err.code!==11000)throw err;}
 const saved=await c.findOne({_id:k});
 if(!saved||!Object.keys(event).every(k=>k.endsWith('DocumentId')?same(event[k],saved[k]):event[k]===saved[k]))throw Error('Communication outbox conflict');
 const r=await D.collection(kind).updateOne({_id:doc._id,'communicationEmailIntent.version':1,'communicationEmailIntent.name':e.name,'communicationEmailIntent.userId':e.userId},{$set:{communicationEmailRecordedAt:now},$unset:{communicationEmailNextAt:1,communicationEmailError:1}});
 if(r.matchedCount!==1)throw Error('Communication acknowledgement conflict');
}
export async function recoverCommunicationEmails(D,limit=10){
 assertRuntime('Communication email recovery');if(!Number.isSafeInteger(limit)||limit<1||limit>25)throw Error('Invalid limit');
 let n=0;for(const kind of Object.values(rules)){
  const c=D.collection(kind),now=new Date(),rows=await c.find({'communicationEmailIntent.version':1,communicationEmailRecordedAt:{$exists:false},$or:[{communicationEmailNextAt:{$exists:false}},{communicationEmailNextAt:{$lte:now}}]}).sort({'communicationEmailIntent.at':1}).limit(limit).toArray();
  for(const row of rows){try{await recordCommunicationEmail(D,kind,row);n++;}catch{await c.updateOne({_id:row._id,'communicationEmailIntent.version':1,communicationEmailRecordedAt:{$exists:false}},{$set:{communicationEmailNextAt:new Date(+now+300000),communicationEmailError:'reconciliation_required'}});}}
 }return n;
}
export async function resolveCommunicationRecipient(D,row){
 if(!Object.hasOwn(rules,row?.name)||row.communicationEventVersion!==1||rules[row.name]!==row.sourceKind||!valid(row.eventId)||!valid(row.userId)||row._id!==key(row.name,row.eventId,row.userId))return null;
 const s=await source(D,row.sourceKind,row.eventId,row.sourceDocumentId);
 if(!s||s.e.name!==row.name||s.u.id!==row.userId||!same(s.u._id,row.userDocumentId)||s.path!==row.path||!contactVerified(s.u,'email')||s.u.emailPreferences?.[row.name]!==true||typeof s.u.email!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.u.email)||/[\r\n]/.test(s.u.email))return null;
 return {to:s.u.email};
}
export const drainCommunicationEmails=(D,deliver,options)=>drainOutbox(D,{name:{$in:Object.keys(rules)},communicationEventVersion:1},resolveCommunicationRecipient,deliver,options);
export function communicationDeliveryEnabled(env=process.env){
 if(env.APP_ENV!=='production'||env.NODE_ENV!=='production'||env.TRANSACTIONAL_EMAIL_ENABLED!=='true'||env.COMMUNICATION_EMAIL_ENABLED!=='true'||!env.RESEND_API_KEY||!env.RESEND_FROM_EMAIL)return false;
 try{const u=new URL(env.APP_ORIGIN);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
}
