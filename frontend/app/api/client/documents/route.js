import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {clientOwnsDocument,visibleDocument,canReview,clientDocument} from '@/lib/client-documents.mjs';
import {uniqueDocument,uniqueIdentity,recipientFor,revisionFilter,notificationEvent,flushDocumentNotifications,documentProfessional,quoteAcceptedIntent} from '@/lib/document-workflow.mjs';
import {v4 as uuid} from 'uuid';
export async function GET(req) {
  try {
    const D=await db(), actor=await getUserFromRequest(req,D);
    if(!actor)return json({error:'unauthorized'},401);
    if(actor.role!=='client')return json({error:'forbidden'},403);
    const leads=await D.collection('leads').find({clientId:actor.id},{projection:{id:1,clientId:1}}).toArray();
    const byId=new Map(leads.map(l=>[l.id,l]));
    const result={quotes:[],invoices:[]};
    for(const kind of ['quotes','invoices']){
      const docs=await D.collection(kind).find({$or:[{clientId:actor.id},{leadId:{$in:[...byId.keys()]}}]}).sort({createdAt:-1}).toArray();
      for(const doc of docs){
        if(!visibleDocument(doc,kind)||!await uniqueDocument(D,kind,doc.id)||(await recipientFor(D,doc))?.id!==actor.id)continue;
        const pro=await uniqueIdentity(D,'pro_profiles','id',doc.proId);
        result[kind].push(clientDocument(doc,kind,pro));
      }
    }
    return json(result);
  } catch {return json({error:'Could not load documents'},500);}
}
export async function POST(req){
  try {
    const D=await db(),actor=await getUserFromRequest(req,D);
    if(!actor)return json({error:'unauthorized'},401);
    if(actor.role!=='client')return json({error:'forbidden'},403);
    const body=await req.json().catch(()=>({}));
    const {kind,id,action}=body;
    if(!['quotes','invoices'].includes(kind)||typeof id!=='string'||!id||!(['approve','modify'].includes(action)||(kind==='quotes'&&action==='decline')))return json({error:'Invalid review action'},400);
    const note=typeof body.note==='string'?body.note.trim():'';
    if(action==='modify'&&(!note||note.length>2000))return json({error:'Enter a modification request (1–2000 characters)'},400);
    if(body.note!=null&&typeof body.note!=='string'||note.length>2000)return json({error:'Invalid review note'},400);
    const col=D.collection(kind),doc=await uniqueDocument(D,kind,id);
    if((await recipientFor(D,doc))?.id!==actor.id||!visibleDocument(doc,kind))return json({error:'Document not found'},404);
    if(!canReview(doc,kind))return json({error:'Document cannot be reviewed in its current state'},409);
    // Compare the displayed revision and atomically reject concurrent edits/reviews.
    if(String(body.revision??'')!==String(doc.updatedAt?new Date(doc.updatedAt).toISOString():''))return json({error:'Document changed; refresh and review again'},409);
    const now=new Date(),event={id:uuid(),type:action==='approve'?'accepted':action==='decline'?'declined':'modification_requested',at:now,actorRole:'client',actorId:actor.id,...(note?{note}:{})};
    const reviewStatus=action==='approve'?'accepted':action==='decline'?'declined':'modification_requested';
    const patch={updatedAt:now,reviewStatus};
    if(action==='approve'){Object.assign(patch,{acceptedAt:now,acceptedBy:actor.id,acceptedByRole:'client'});if(kind==='quotes')patch.status='accepted';}
    if(action==='decline')patch.status='declined';
    const pro=await documentProfessional(D,doc);
    if(!pro)return json({error:'Professional identity requires review'},409);
    const intent=kind==='quotes'&&action==='approve'?await quoteAcceptedIntent(D,doc,await recipientFor(D,doc),pro,now):null;
    if(intent)patch.quoteEmailIntent=intent;
    const notification=notificationEvent(pro?.userId,{id:event.id,type:kind==='quotes'?'quote':'invoice',title:action==='approve'?'Document accepted':action==='decline'?'Estimate declined':'Document modification requested',body:(kind==='quotes'?'Estimate ':'Invoice ')+id.slice(0,8),link:'/pro/dashboard?tab='+kind});
    const changed=await col.updateOne(revisionFilter(doc),{$set:patch,$push:{history:event,...(notification?{notificationOutbox:notification}:{})}});
    if(!changed.matchedCount)return json({error:'Document changed; refresh and review again'},409);
    let notified=false;
    if(notification){try{await flushDocumentNotifications(D,notification.userId);notified=true;}catch{}}
    return json({ok:true,notified});
  } catch {return json({error:'Could not complete document review; refresh before retrying'},500);}
}
