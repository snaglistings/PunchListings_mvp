import {sameAccountRecordId} from './session-record-binding.mjs';
import {uniqueProfile} from './core-integrity.mjs';
import {ownedNoteProfile} from './note-ownership.mjs';
import {clientOwnsDocument,visibleDocument} from './client-documents.mjs';
export async function documentOwner(D,actor,doc){
 if(!doc||!actor||actor.role!=='pro')return null;
 const ownership=await ownedNoteProfile(D,actor,doc.proId);
 const p=ownership?.profile;
 if(!p||p.id!==doc.proId)return null;
 const sent=doc.communicationEmailIntent,accepted=doc.quoteEmailIntent;
 if(sent?.name==='quote-received'&&(sent.version!==1||sent.proId!==p.id||!sameAccountRecordId(sent.proDocumentId,p._id)))return null;
 if(accepted&&(accepted.version!==1||accepted.proId!==p.id||!sameAccountRecordId(accepted.proDocumentId,p._id)))return null;
 return p;
}
// Resolve the authenticated professional from an explicit canonical or legacy key.
export async function documentProfile(D,actor,requested){
 if(actor?.role!=='pro'||typeof actor.id!=='string'||!actor.id.trim()||typeof requested!=='string'||!requested.trim())return null;
 const ownership=await ownedNoteProfile(D,actor,requested);
 return ownership?.profile??null;
}
export async function uniqueDocument(D,kind,id){
 if(!['quotes','invoices','estimate_templates','recurring_invoices'].includes(kind)||typeof id!=='string'||!id.trim())return null;
 const col=D.collection(kind),doc=await col.findOne({id});
 if(!doc?._id||await col.findOne({id,_id:{$ne:doc._id}}))return null;
 return doc;
}
// Lookup by globally unique logical identity, not just a role-filtered first match.
export async function uniqueIdentity(D,collection,field,value){
 if(!['users','leads','pro_profiles'].includes(collection)||!['id','email'].includes(field)||typeof value!=='string'||!value.trim())return null;
 const col=D.collection(collection),row=await col.findOne({[field]:value});
 if(!row?._id||await col.findOne({[field]:value,_id:{$ne:row._id}},{projection:{_id:1}}))return null;
 return row;
}
export async function verifiedHomeownerEmail(D,value){
 if(typeof value!=='string')return null;
 const email=value.trim().toLowerCase();
 const client=await uniqueIdentity(D,'users','email',email);
 if(client?.role!=='client'||client.verifiedEmail!==true||(client.status!=null&&client.status!=='active'))return null;
 const identity=await uniqueIdentity(D,'users','id',client.id);
 return identity?.role==='client'&&sameAccountRecordId(identity._id,client._id)&&identity.email===email&&identity.verifiedEmail===true&&(identity.status==null||identity.status==='active')?identity:null;
}
export async function recipientFor(D,doc){
 if(!doc)return null;
 let id=doc.clientId;
 if(doc.leadId){
  const lead=await uniqueIdentity(D,'leads','id',doc.leadId);
  if(!lead?.clientId||(id&&id!==lead.clientId))return null;
  id=lead.clientId;
 }
 const client=await uniqueIdentity(D,'users','id',id);
 if(client?.role!=='client'||(client.status!=null&&client.status!=='active'))return null;
 // Existing durable delivery/acceptance evidence is authoritative when present.
 // Do not attribute a previously bound document to a replacement account.
 const sent=doc.communicationEmailIntent,accepted=doc.quoteEmailIntent;
 if(sent?.name==='quote-received'&&(sent.version!==1||sent.userId!==client.id||!sameAccountRecordId(sent.userDocumentId,client._id)))return null;
 if(accepted&&(accepted.version!==1||accepted.clientId!==client.id||!sameAccountRecordId(accepted.clientDocumentId,client._id)))return null;
 return client;
}
export async function resolveRecipient(D,pro,body){
 if(body.leadId){
  if(typeof body.leadId!=='string')throw Error('Invalid job');
  const lead=await uniqueIdentity(D,'leads','id',body.leadId);
  if(!lead||!Array.isArray(lead.revealedBy)||!lead.revealedBy.includes(pro.id))throw Error('Select an unambiguous lead you have purchased');
  const client=lead.clientId?await recipientFor(D,{leadId:lead.id,clientId:lead.clientId}):null;
  if(lead.clientId&&!client)throw Error('Homeowner identity requires reconciliation');
  return {leadId:lead.id,clientId:client?.id||null,clientName:client?.name||lead.name||'',clientEmail:client?.email||lead.email||''};
 }
 if(body.recipientEmail){
  const client=await verifiedHomeownerEmail(D,body.recipientEmail);
  if(!client)throw Error('Use an unambiguous registered homeowner’s verified email address');
  return {leadId:null,clientId:client.id,clientName:client.name||body.clientName||'',clientEmail:client.email};
 }
 return {leadId:null,clientId:null,clientName:String(body.clientName||'').slice(0,120)};
}
export async function canReadDocument(D,actor,doc,kind){
 if(await documentOwner(D,actor,doc))return true;
 if(actor?.role!=='client'||!doc||!visibleDocument(doc,kind))return false;
 const client=await recipientFor(D,doc);
 return client?.id===actor.id;
}
export async function notifyDocument(D,userId,event){
 if(!userId)return false;
 try{await D.collection('notifications').updateOne({id:event.id},{$setOnInsert:{...event,userId,read:false,createdAt:new Date()}},{upsert:true});return true;}catch{return false;}
}
export function revisionFilter(doc){
 if(!doc?._id)throw Error('Missing document identity');
 return {_id:doc._id,id:doc.id,proId:doc.proId,clientId:doc.clientId??null,leadId:doc.leadId??null,updatedAt:doc.updatedAt??null,status:doc.status??null,acceptedAt:doc.acceptedAt??null};
}

export function notificationEvent(userId,event){return userId?{...event,userId,read:false,createdAt:event.createdAt||new Date()}:null;}
export async function flushDocumentNotifications(D,userId){
 // Durable events are embedded in the same document write as the state change.
 // Materialization is idempotent and never resets an existing read flag.
 for(const kind of ['quotes','invoices']){
 const col=D.collection(kind);
 const docs=await col.find({'notificationOutbox.userId':userId},{projection:{notificationOutbox:1}}).limit(100).toArray();
 for(const doc of docs)for(const event of doc.notificationOutbox||[]){
 if(event.userId!==userId)continue;
 await D.collection('notifications').updateOne({_id:'document:'+event.id},{$setOnInsert:event},{upsert:true});
 await col.updateOne({_id:doc._id},{$pull:{notificationOutbox:{id:event.id,userId}}});
 }
 }
}

export async function documentProfessional(D,doc){
 const p=await uniqueProfile(D,doc?.proId);
 if(!p||!doc||p.id!==doc.proId)return null;
 const sent=doc.communicationEmailIntent,accepted=doc.quoteEmailIntent;
 if(sent?.name==='quote-received'&&(sent.version!==1||sent.proId!==p.id||!sameAccountRecordId(sent.proDocumentId,p._id)))return null;
 if(accepted&&(accepted.version!==1||accepted.proId!==p.id||!sameAccountRecordId(accepted.proDocumentId,p._id)))return null;
 return p;
}
// Both quote approval routes persist the same versioned intent with the acceptance.
export async function quoteAcceptedIntent(D,doc,client,pro,now){
 if(!client||!pro||!client._id||!pro._id||client.id===pro.userId)return null;
 const user=await uniqueIdentity(D,'users','id',pro.userId);
 if(!user?._id||user.role!=='pro'||(user.status!=null&&user.status!=='active'))return null;
 return {version:1,at:now,clientId:client.id,clientDocumentId:client._id,proId:pro.id,proDocumentId:pro._id,userId:user.id,userDocumentId:user._id};
}
