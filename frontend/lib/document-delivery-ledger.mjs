import {createHash,randomUUID} from 'node:crypto';
import {sameAccountRecordId,accountRecordBinding} from './session-record-binding.mjs';
import {revisionFilter} from './document-workflow.mjs';

// One delivery per document revision and identical request. A provider call
// with unknown outcome is never automatically replayed.
export async function claimDocumentDelivery(D,kind,doc,actor,request){
 const revision=revisionFilter(doc);
 if(accountRecordBinding({_id:doc._id})===null)throw Error('Delivery document identity requires review');
 // Retain the historical fingerprint for retry compatibility; verify the typed
 // document ID before accepting any existing record with that fingerprint.
 const fingerprint=JSON.stringify([kind,String(doc._id),doc.id,doc.proId,actor.id,revision.updatedAt,revision.status,revision.acceptedAt,revision.clientId,revision.leadId,request.channel,request.to,request.subject??null,request.message??null]);
 const requestFingerprint='document-delivery:'+createHash('sha256').update(fingerprint).digest('hex');
 const col=D.collection('document_deliveries'),token=randomUUID();
 let id=requestFingerprint;
 if(request.resendOf!=null||request.resendKey!=null){
  if(typeof request.resendOf!=='string'||!/^document-delivery:[a-f0-9]{64}$/.test(request.resendOf)||
     typeof request.resendKey!=='string'||!/^[A-Za-z0-9_-]{16,80}$/.test(request.resendKey))
   return {error:'Invalid controlled resend request',status:400};
  const prior=await col.findOne({_id:request.resendOf});
  if(!prior||prior.state!=='accepted'||prior.receipt?.mock!==false||prior.actorId!==actor.id||
     prior.kind!==kind||prior.logicalId!==doc.id||prior.proId!==doc.proId||!sameAccountRecordId(prior.documentId,doc._id)||
     (prior.requestFingerprint??prior._id)!==requestFingerprint||prior.channel!==request.channel||
     !(prior.receipt.msgId||prior.receipt.sid)||
     !doc.history?.some(h=>h.id===prior._id&&h.actorId===actor.id&&h.channel===prior.channel&&h.messageId===(prior.receipt.msgId||prior.receipt.sid)))
   return {error:'Prior delivery is not confirmed for this document revision; reconcile before resending',status:409};
  id='document-delivery:'+createHash('sha256').update(JSON.stringify([requestFingerprint,prior._id,request.resendKey])).digest('hex');
 }
 // Claim retention on the actual document before any ledger insert or external
 // provider call. Deletion uses the inverse predicate in the same collection.
 // Never clear the marker automatically: an uncertain send needs retained evidence.
 const protectedDoc=await D.collection(kind).updateOne(revision,{$set:{deliveryRetentionRequired:true}});
 if(protectedDoc.matchedCount!==1)return {error:'Document changed; reload before delivery',status:409};
 const record={_id:id,kind,documentId:doc._id,logicalId:doc.id,proId:doc.proId,actorId:actor.id,actorRole:actor.role,channel:request.channel,
  recipient:request.to,requestFingerprint,resendOf:request.resendOf??null,revision,token,state:'calling',createdAt:new Date()};
 try{await col.insertOne(record);return {record,invoke:true};}
 catch(e){if(e.code!==11000)throw e;}
 let current=await col.findOne({_id:id});
 if(!current||current.actorId!==actor.id||current.proId!==doc.proId||current.kind!==kind||current.logicalId!==doc.id||!sameAccountRecordId(current.documentId,doc._id))throw Error('Delivery identity conflict');
 if(current.state==='retryable'){
  const changed=await col.updateOne({_id:id,state:'retryable',token:current.token},{$set:{state:'calling',token,updatedAt:new Date()}});
  if(changed.matchedCount===1)return {record:{...current,state:'calling',token},invoke:true};
  current=await col.findOne({_id:id});
 }
 return {record:current,invoke:false};
}
export async function acknowledgeDocumentDelivery(D,record,result){
 const acceptedAt=new Date(),receipt={mock:!!result.mock,msgId:result.msgId??null,sid:result.sid??null,status:result.status??null};
 const changed=await D.collection('document_deliveries').updateOne({_id:record._id,token:record.token,state:'calling'},{$set:{state:'accepted',receipt,acceptedAt}});
 if(changed.matchedCount!==1)throw Error('Delivery acknowledgement requires reconciliation');
 return {...record,state:'accepted',receipt,acceptedAt};
}
export async function releaseUnsentDelivery(D,record){
 // Only called when configuration proves that no provider invocation occurred.
 const changed=await D.collection('document_deliveries').updateOne({_id:record._id,token:record.token,state:'calling'},{$set:{state:'retryable',updatedAt:new Date()}});
 if(changed.matchedCount!==1)throw Error('Delivery retry state requires reconciliation');
}
export async function recordDeliveryHistory(D,kind,doc,record,history){
 const col=D.collection(kind),receipt=record.receipt;
 const exact={_id:doc._id,id:doc.id,proId:doc.proId};
 const changed=await col.updateOne({...revisionFilter(doc),'history.id':{$ne:record._id}},
  {...(receipt.mock?{}:{$set:{lastSentAt:record.acceptedAt,lastSentChannel:record.channel}}),$push:{history}});
 if(!changed.matchedCount){
  const current=await col.findOne(exact,{projection:{history:1}});
  if(!current?.history?.some(h=>h.id===record._id&&h.messageId===history.messageId&&h.actorId===record.actorId&&h.channel===record.channel))return false;
 }
 return true;
}

export async function reconcileAcceptedDelivery(D,kind,doc,actor,deliveryId){
 if(typeof deliveryId!=='string'||!/^document-delivery:[a-f0-9]{64}$/.test(deliveryId))return {status:400,error:'Invalid delivery identifier'};
 const record=await D.collection('document_deliveries').findOne({_id:deliveryId});
 if(!record||record.kind!==kind||record.logicalId!==doc.id||record.proId!==doc.proId||record.actorId!==actor.id||
    !sameAccountRecordId(record.documentId,doc._id))return {status:404,error:'Delivery not found'};
 if(record.state!=='accepted')return {status:409,error:'Provider outcome is not independently confirmed'};
 const receipt=record.receipt;
 if(!receipt||!(receipt.msgId||receipt.sid)||!(record.acceptedAt instanceof Date)||!['email','sms'].includes(record.channel))
  return {status:409,error:'Delivery evidence requires reconciliation'};
 if(doc.history?.some(h=>h.id===record._id&&h.actorId===actor.id&&h.channel===record.channel&&h.messageId===(receipt.msgId||receipt.sid)))
  return {status:200,ok:true,alreadyRecorded:true};
 const same=(a,b)=>a instanceof Date&&b instanceof Date?+a===+b:a===b||!!(a&&b&&a._bsontype===b._bsontype&&typeof a.equals==='function'&&a.equals(b));
 const revision=revisionFilter(doc);
 if(!record.revision||Object.keys(revision).some(key=>!same(revision[key],record.revision[key]))||
    typeof record.recipient!=='string'||!record.recipient||record.actorRole!=='pro')
  return {status:409,error:'Historical receipt needs independent review; document revision or recipient evidence changed'};
 const history={id:record._id,type:receipt.mock?'sms_simulated':'sent',at:record.acceptedAt,channel:record.channel,to:record.recipient,
  actorRole:record.actorRole,actorId:record.actorId,provider:receipt.mock?'mock':record.channel==='sms'?'twilio':'resend',messageId:receipt.msgId||receipt.sid};
 return await recordDeliveryHistory(D,kind,doc,record,history)?{status:200,ok:true}:{status:409,error:'Document changed; review delivery receipt'};
}
