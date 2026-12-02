import {json,stripPwd} from '@/lib/api-helpers';
import {getDb,withDbTransaction} from '@/lib/mongodb';
import {getUserFromRequest} from '@/lib/jwt';
import {disputeAccess,disputeEvents} from '@/lib/phase4-events.mjs';
import {enqueueEmail,queueKey} from '@/lib/email-queue.mjs';
import {randomUUID} from 'node:crypto';
const transitions={open:['in_review','resolved','closed'],in_review:['resolved','closed'],resolved:['closed'],closed:[]};
export async function GET(req,{params}){
 const {id}=await params,D=await getDb(),actor=await getUserFromRequest(req,D);
 if(!actor)return json({error:'unauthorized'},401);
 const d=await D.collection('disputes').findOne({id});
 const pro=d&&await D.collection('pro_profiles').findOne({id:d.proId});
 if(!d||!disputeAccess(actor,d,pro))return json({error:'not found'},404);
 return json(stripPwd(d));
}
export async function PATCH(req,{params}){
 try{
 const {id}=await params,D=await getDb(),actor=await getUserFromRequest(req,D);
 if(!actor||!['admin','subAdmin'].includes(actor.role))return json({error:'forbidden'},403);
 const {status,resolution,adminNote,evidenceUrl}=await req.json();
 for(const value of [resolution,adminNote,evidenceUrl])if(value!==undefined&&(typeof value!=='string'||value.length>10000))return json({error:'invalid update'},400);
 if(evidenceUrl&&!/^https:\/\//i.test(evidenceUrl))return json({error:'invalid evidence URL'},400);
 const result=await withDbTransaction(async(D,session)=>{
 const c=D.collection('disputes'),d=await c.findOne({id},{session});
 if(!d)return {code:404,error:'not found'};
 if(status&&status!==d.status&&!transitions[d.status]?.includes(status))return {code:409,error:'invalid transition'};
 const now=new Date(),update={updatedAt:now},timeline=[];
 if(status&&status!==d.status){
 update.status=status;
 if(status==='closed')update.closedAt=now;
 timeline.push({id:randomUUID(),type:'status_change',from:d.status,to:status,actorId:actor.id,at:now});
 }
 if(resolution!==undefined)update.resolution=resolution;
 if(adminNote)timeline.push({id:randomUUID(),type:'note',body:adminNote,actorId:actor.id,at:now});
 if(evidenceUrl)timeline.push({id:randomUUID(),type:'evidence',url:evidenceUrl,actorId:actor.id,at:now});
 await c.updateOne({_id:d._id},{$set:update,...(timeline.length?{$push:{timeline:{$each:timeline}}}:{})},{session});
 if(status==='resolved'&&d.status!=='resolved'){
 const pro=await D.collection('pro_profiles').findOne({id:d.proId},{session});
 for(const event of disputeEvents(d,pro,'dispute-resolved')){
 await D.collection('notifications').updateOne({_id:queueKey(event)},{$setOnInsert:{id:queueKey(event),userId:event.userId,type:'dispute',title:'Dispute resolved',body:'View the resolution in your dashboard.',link:event.path,read:false,createdAt:now}},{upsert:true,session});
 if(process.env.TRANSACTIONAL_EMAIL_ENABLED==='true')await enqueueEmail(D,event,session);
 }
 }
 return {dispute:stripPwd(await c.findOne({_id:d._id},{session}))};
 });
 return result.code?json({error:result.error},result.code):json({ok:true,dispute:result.dispute});
 }catch{return json({error:'dispute unavailable'},503);}
}
