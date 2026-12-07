import {createHash} from 'node:crypto';
import {ownedProfile,uniqueProfile} from './core-integrity.mjs';
import {contactVerified} from './account-verification.mjs';
import {verifiedGuestEmail} from './guest-lead-verification.mjs';
import {drainOutbox} from './transactional-outbox.mjs';
import {assertRuntime} from './build-safety.mjs';
const NAME='lead-photo-request',path='/client/dashboard?tab=jobs',guestPath='/jobs/new';
const valid=v=>typeof v==='string'&&v.length>0&&v.length<=255;
const same=(a,b)=>a!=null&&b!=null&&(a===b||(typeof a.equals==='function'&&a.equals(b)));
const one=async(D,n,q)=>{const rows=await D.collection(n).find(q).limit(2).toArray();return rows.length===1?rows[0]:null;};
const key=(l,p)=>createHash('sha256').update(JSON.stringify([NAME,l,p])).digest('hex');
const active=l=>['active','new','revealed'].includes(l?.status)&&(!l.expiresAt||+new Date(l.expiresAt)>Date.now());
const guest=l=>l.clientId==null&&l.consent===true&&verifiedGuestEmail(l);
const email=v=>typeof v==='string'&&v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)&&!/[\r\n]/.test(v);
export async function requestLeadPhotos(D,actor,id){
 assertRuntime('Lead photo request');
 if(!valid(id))return {status:400};
 const l=await one(D,'leads',{id});
 if(!l)return {status:404};
 const p=await ownedProfile(D,actor,actor?.id);
 if(!p||!active(l)||!Array.isArray(l.revealedBy)||!l.revealedBy.includes(p.id))return {status:403};
 const client=valid(l.clientId)?await one(D,'users',{id:l.clientId}):null;
 if(valid(l.clientId)?(!client||client.role!=='client'||(client.status!=null&&client.status!=='active')):(!guest(l)||!email(l.email)))return {status:403};
 const event={id:key(l.id,p.id),version:1,proId:p.id,proUserId:p.userId,proDocumentId:p._id,clientId:l.clientId??null,clientDocumentId:client?._id??null,requestedAt:new Date()};
 const guard={_id:l._id,id:l.id,status:l.status,clientId:l.clientId??null,revealedBy:p.id,'photoEmailEvents.id':{$ne:event.id},...(client?{}:{email:l.email,'guestVerification.state':'verified','guestVerification.destination':l.email,consent:true})};
 const write=await D.collection('leads').updateOne(guard,{$push:{photoEmailEvents:event,photoRequests:{requestedAt:event.requestedAt}},$set:{photoEmailPending:true},$inc:{photoEmailRevision:1}});
 if(write.modifiedCount===1)return {status:200,queued:true};
 const current=await one(D,'leads',{id});
 const existing=current?.photoEmailEvents?.find(e=>e.id===event.id);
 if(current&&same(current._id,l._id)&&active(current)&&current.clientId===l.clientId&&current.revealedBy?.includes(p.id)&&existing&&same(existing.proDocumentId,p._id)&&existing.proUserId===p.userId)return {status:200,queued:true,alreadyRequested:true};
 return {status:409};
}
export async function recordPhotoEmails(D,candidate){
 const l=await one(D,'leads',{id:candidate.id});
 if(!l||!same(l._id,candidate._id)||!Number.isSafeInteger(l.photoEmailRevision)||!Array.isArray(l.photoEmailEvents))throw Error('Photo request identity conflict');
 const c=D.collection('email_outbox');
 for(const e of l.photoEmailEvents){
  if(e.version!==1||e.id!==key(l.id,e.proId)||!valid(e.proId)||!valid(e.proUserId)||e.proDocumentId==null||e.clientId!==(l.clientId??null))throw Error('Photo intent conflict');
  const event={name:NAME,photoEventVersion:1,eventId:l.id,userId:e.clientId??'guest:'+l.id,path:e.clientId?path:guestPath,leadDocumentId:l._id,proId:e.proId,proUserId:e.proUserId,proDocumentId:e.proDocumentId,clientDocumentId:e.clientDocumentId};
  const now=new Date();try{await c.updateOne({_id:e.id},{$setOnInsert:{...event,status:'pending',attempts:0,createdAt:now,nextAt:now}},{upsert:true});}catch(err){if(err.code!==11000)throw err;}
  const saved=await c.findOne({_id:e.id});
  if(!saved||!Object.keys(event).every(k=>['leadDocumentId','proDocumentId','clientDocumentId'].includes(k)?(event[k]==null?saved[k]==null:same(event[k],saved[k])):event[k]===saved[k]))throw Error('Photo outbox conflict');
 }
 await D.collection('leads').updateOne({_id:l._id,id:l.id,photoEmailRevision:l.photoEmailRevision},{$set:{photoEmailPending:false,photoEmailRecordedAt:new Date()},$unset:{photoEmailNextAt:1}});
}
export async function recoverPhotoEmails(D,limit=10){
 assertRuntime('Photo email recovery');if(!Number.isSafeInteger(limit)||limit<1||limit>25)throw Error('Invalid recovery limit');
 const c=D.collection('leads'),now=new Date(),rows=await c.find({photoEmailPending:true,$or:[{photoEmailNextAt:{$exists:false}},{photoEmailNextAt:{$lte:now}}]}).sort({createdAt:1}).limit(limit).toArray();
 let n=0;for(const l of rows){try{await recordPhotoEmails(D,l);n++;}catch{await c.updateOne({_id:l._id,id:l.id,photoEmailRevision:l.photoEmailRevision,photoEmailPending:true},{$set:{photoEmailNextAt:new Date(+now+300000)}});}}return n;
}
export async function resolvePhotoRecipient(D,row){
 if(row.name!==NAME||row.photoEventVersion!==1||!valid(row.eventId)||!valid(row.proId)||row._id!==key(row.eventId,row.proId))return null;
 const l=await one(D,'leads',{id:row.eventId});
 if(!l||!same(l._id,row.leadDocumentId)||!active(l)||!l.revealedBy?.includes(row.proId))return null;
 const events=l.photoEmailEvents?.filter(e=>e.id===row._id)||[],e=events[0];
 if(events.length!==1||e.version!==1||e.proId!==row.proId||e.proUserId!==row.proUserId||!same(e.proDocumentId,row.proDocumentId)||e.clientId!==(l.clientId??null))return null;
 const p=await uniqueProfile(D,row.proId),u=await one(D,'users',{id:row.proUserId});
 if(!p||!same(p._id,row.proDocumentId)||p.userId!==row.proUserId||u?.role!=='pro'||(u.status!=null&&u.status!=='active'))return null;
 if(!e.clientId)return guest(l)&&row.userId==='guest:'+l.id&&row.path===guestPath&&row.clientDocumentId==null&&email(l.email)?{to:l.email}:null;
 const client=await one(D,'users',{id:e.clientId});
 if(row.userId!==e.clientId||row.path!==path||!client||!same(client._id,e.clientDocumentId)||!same(client._id,row.clientDocumentId)||client.role!=='client'||(client.status!=null&&client.status!=='active')||!contactVerified(client,'email')||client.emailPreferences?.[NAME]!==true||!email(client.email))return null;
 return {to:client.email};
}
export const drainPhotoEmails=(D,deliver,options)=>drainOutbox(D,{name:NAME,photoEventVersion:1},resolvePhotoRecipient,deliver,options);
export function photoEmailMessage(row,origin){
 const base=new URL(origin);if(base.protocol!=='https:'||base.username||base.password||![path,guestPath].includes(row.path))throw Error('Invalid application link');
 return {subject:'More photos requested for your PunchListings project',body:'A professional who purchased access to your request would like more project photos. Sign in or return to PunchListings for next steps: '+new URL(row.path,base).href};
}
