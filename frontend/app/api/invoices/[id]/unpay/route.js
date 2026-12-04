import {db,json,stripPwd} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {documentOwner,recipientFor,revisionFilter,notifyDocument} from '@/lib/document-workflow.mjs';
import {v4 as uuid} from 'uuid';
export async function POST(req,{params}){
 try{
 const {id}=await params,D=await db(),actor=await getUserFromRequest(req,D);
 if(!actor)return json({error:'unauthorized'},401);
 const col=D.collection('invoices'),doc=await col.findOne({id});
 if(!await documentOwner(D,actor,doc))return json({error:'not found'},404);
 const body=await req.json().catch(()=>({})),reason=typeof body.reason==='string'?body.reason.trim():'';
 if(!reason||reason.length>2000)return json({error:'A reason is required'},400);
 if(doc.status!=='paid')return json({error:'Invoice is not paid'},409);
 const now=new Date(),event={id:uuid(),type:'unpaid',at:now,actorRole:actor.role,actorId:actor.id,reason};
 const patch={updatedAt:now,status:'unpaid',paidAt:null,unpaidAt:now,unpaidReason:reason};
 const changed=await col.updateOne(revisionFilter(doc),{$set:patch,$push:{history:event}});
 if(!changed.matchedCount)return json({error:'Invoice changed; reload'},409);
 const recipient=await recipientFor(D,doc);
 const notified=doc.lastSentAt?await notifyDocument(D,recipient?.id,{id:event.id,type:'invoice',title:'Invoice payment status updated',body:'Invoice '+id.slice(0,8)+' is marked unpaid',link:'/client/dashboard?tab=invoices'}):false;
 return json({ok:true,notified,invoice:stripPwd(await col.findOne({id}))});
 }catch{return json({error:'Payment status update failed; refresh before retrying'},500);}
}
