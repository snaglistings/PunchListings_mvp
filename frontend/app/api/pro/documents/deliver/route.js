import {quoteReceivedIntent} from '@/lib/communication-email.mjs';
import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {verifiedHomeownerEmail,uniqueDocument,documentOwner,recipientFor,notifyDocument,revisionFilter,notificationEvent,flushDocumentNotifications} from '@/lib/document-workflow.mjs';
import {v4 as uuid} from 'uuid';
export async function POST(req){
 try{
 const D=await db(),actor=await getUserFromRequest(req,D);
 if(!actor)return json({error:'unauthorized'},401);
 const {kind,id,recipientEmail}=await req.json();
 if(!['quotes','invoices'].includes(kind)||typeof id!=='string')return json({error:'Invalid document'},400);
 const col=D.collection(kind),doc=await uniqueDocument(D,kind,id);
 const pro=await documentOwner(D,actor,doc);
 if(!pro)return json({error:'Document not found'},404);
 let recipient=await recipientFor(D,doc);
 if(!recipient&&!doc.leadId&&!doc.clientId&&typeof recipientEmail==='string'){
 recipient=await verifiedHomeownerEmail(D,recipientEmail);
 }
 if(!recipient)return json({error:'Associate this document with a registered homeowner first'},400);
 if(['cancelled','void','declined'].includes(doc.status))return json({error:'Document cannot be delivered'},409);
 const now=new Date(),eventId=uuid(),event={id:eventId,type:'sent',channel:'dashboard',actorRole:'pro',actorId:actor.id,at:now};
 const notification=notificationEvent(recipient.id,{id:eventId,type:kind==='quotes'?'quote':'invoice',title:kind==='quotes'?'Estimate received':'Invoice received',body:(pro.businessName||'Your professional')+' sent a document for review',link:'/client/dashboard?tab='+(kind==='quotes'?'estimates':'invoices')});
 const intent=kind==='quotes'?await quoteReceivedIntent(D,doc,recipient,pro,now):null;
 const changed=await col.updateOne({...revisionFilter(doc),clientId:doc.clientId??null,leadId:doc.leadId??null},{$set:{...(intent?{communicationEmailIntent:intent}:{}),clientId:recipient.id,clientEmail:recipient.email,clientName:recipient.name||doc.clientName,lastSentAt:now,lastSentChannel:'dashboard',dashboardDeliveredAt:now,updatedAt:now,reviewStatus:doc.acceptedAt?'accepted':'awaiting_review'},$push:{history:event,notificationOutbox:notification}});
 if(!changed.matchedCount)return json({error:'Document changed; reload before sending'},409);
 let notified=false;try{await flushDocumentNotifications(D,recipient.id);notified=true;}catch{}
 return json({ok:true,notified});
 }catch{return json({error:'Dashboard delivery failed; refresh before retrying'},500);}
}
