import {db,json,stripPwd} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {uniqueDocument,documentOwner,recipientFor,revisionFilter,notifyDocument,notificationEvent,flushDocumentNotifications,documentProfessional,quoteAcceptedIntent} from '@/lib/document-workflow.mjs';
import {clientDocument,canReview,visibleDocument} from '@/lib/client-documents.mjs';
import {v4 as uuid} from 'uuid';
export async function POST(req,{params}){
 try{
 const {id}=await params,D=await db(),actor=await getUserFromRequest(req,D);
 if(!actor)return json({error:'unauthorized'},401);
 const col=D.collection('quotes'),doc=await uniqueDocument(D,'quotes',id);
 if(!doc)return json({error:'not found'},404);
 const recipient=await recipientFor(D,doc),owner=await documentOwner(D,actor,doc);
 const client=actor.role==='client'&&recipient?.id===actor.id&&visibleDocument(doc,'quotes');
 // Professionals may record offline acceptance only for unlinked documents.
 if(!client&&!(owner&&!recipient&&!doc.clientId&&!doc.leadId))return json({error:'not found'},404);
 if(doc.acceptedAt)return json({ok:true,quote:client?clientDocument(doc,'quotes'):stripPwd(doc),alreadyAccepted:true});
 if(!canReview(doc,'quotes'))return json({error:'Document cannot be accepted'},409);
 const body=await req.json().catch(()=>({}));
 if(client&&String(body.revision??'')!==String(doc.updatedAt?new Date(doc.updatedAt).toISOString():''))return json({error:'Refresh and review the current document'},409);
 const now=new Date(),event={id:uuid(),type:'accepted',at:now,actorRole:actor.role,actorId:actor.id};
 const patch={acceptedAt:now,acceptedBy:actor.id,acceptedByRole:actor.role,updatedAt:now,reviewStatus:'accepted',status:'accepted'};
 const pro=await documentProfessional(D,doc);
 if(!pro)return json({error:'Professional identity requires review'},409);
 const intent=client?await quoteAcceptedIntent(D,doc,recipient,pro,now):null;
 if(intent)patch.quoteEmailIntent=intent;
 const notification=notificationEvent(pro?.userId,{id:event.id,type:'quote',title:'Document accepted',body:'Document '+id.slice(0,8)+' accepted',link:'/pro/dashboard?tab=quotes'});
 const changed=await col.updateOne(revisionFilter(doc),{$set:patch,$push:{history:event,...(notification?{notificationOutbox:notification}:{})}});
 if(!changed.matchedCount)return json({error:'Document changed; reload'},409);
 let notified=false;if(notification){try{await flushDocumentNotifications(D,notification.userId);notified=true;}catch{}}
 const updated=await col.findOne({_id:doc._id,id,proId:doc.proId});
 if(!updated)return json({error:'Document changed; reload'},409);
 return json({ok:true,notified,quote:client?clientDocument(updated,'quotes',pro):stripPwd(updated)});
 }catch{return json({error:'Approval failed; refresh before retrying'},500);}
}
