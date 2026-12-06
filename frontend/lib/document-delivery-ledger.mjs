import {createHash,randomUUID} from 'node:crypto';
import {revisionFilter} from './document-workflow.mjs';

// One delivery per document revision and identical request. A provider call
// with unknown outcome is never automatically replayed.
export async function claimDocumentDelivery(D,kind,doc,actor,request){
 const revision=revisionFilter(doc);
 const fingerprint=JSON.stringify([kind,String(doc._id),doc.id,doc.proId,actor.id,revision.updatedAt,revision.status,revision.acceptedAt,revision.clientId,revision.leadId,request.channel,request.to,request.subject??null,request.message??null]);
 const id='document-delivery:'+createHash('sha256').update(fingerprint).digest('hex');
 const col=D.collection('document_deliveries'),token=randomUUID();
 const record={_id:id,kind,documentId:doc._id,logicalId:doc.id,proId:doc.proId,actorId:actor.id,channel:request.channel,revision,token,state:'calling',createdAt:new Date()};
 try{await col.insertOne(record);return {record,invoke:true};}
 catch(e){if(e.code!==11000)throw e;}
 let current=await col.findOne({_id:id});
 if(!current||current.actorId!==actor.id||current.proId!==doc.proId||current.kind!==kind||current.logicalId!==doc.id||String(current.documentId)!==String(doc._id))throw Error('Delivery identity conflict');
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
