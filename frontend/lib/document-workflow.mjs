import {ownedNoteProfile} from './note-ownership.mjs';
import {clientOwnsDocument,visibleDocument} from './client-documents.mjs';
export async function documentOwner(D,actor,doc){
 if(!doc||!actor||actor.role!=='pro')return null;
 const ownership=await ownedNoteProfile(D,actor,doc.proId);
 return ownership?.profile.id===doc.proId ? ownership.profile : null;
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
export async function recipientFor(D,doc){
 if(doc.leadId){
  const lead=await D.collection('leads').findOne({id:doc.leadId});
  if(!lead?.clientId||(doc.clientId&&doc.clientId!==lead.clientId))return null;
  return D.collection('users').findOne({id:lead.clientId,role:'client'});
 }
 return doc.clientId?D.collection('users').findOne({id:doc.clientId,role:'client'}):null;
}
export async function resolveRecipient(D,pro,body){
 if(body.leadId){
  if(typeof body.leadId!=='string')throw Error('Invalid job');
  const lead=await D.collection('leads').findOne({id:body.leadId});
  if(!lead||!Array.isArray(lead.revealedBy)||!lead.revealedBy.includes(pro.id))throw Error('Select a lead you have purchased');
  const client=lead.clientId?await D.collection('users').findOne({id:lead.clientId,role:'client'}):null;
  return {leadId:lead.id,clientId:client?.id||null,clientName:client?.name||lead.name||'',clientEmail:client?.email||lead.email||''};
 }
 if(body.recipientEmail){
  if(typeof body.recipientEmail!=='string')throw Error('Invalid homeowner email');
  const email=body.recipientEmail.trim().toLowerCase();
  const client=await D.collection('users').findOne({email,role:'client',verifiedEmail:true});
  if(!client)throw Error('Use the registered homeowner’s verified email address');
  return {leadId:null,clientId:client.id,clientName:client.name||body.clientName||'',clientEmail:client.email};
 }
 return {leadId:null,clientId:null,clientName:String(body.clientName||'').slice(0,120)};
}
export async function canReadDocument(D,actor,doc,kind){
 if(await documentOwner(D,actor,doc))return true;
 if(!actor||!doc||!visibleDocument(doc,kind))return false;
 const lead=doc.leadId?await D.collection('leads').findOne({id:doc.leadId}):null;
 return clientOwnsDocument(actor,doc,lead);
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
