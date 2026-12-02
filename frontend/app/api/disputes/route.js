import {json,stripPwd} from '@/lib/api-helpers';
import {getDb,withDbTransaction} from '@/lib/mongodb';
import {getUserFromRequest} from '@/lib/jwt';
import {disputeAccess,disputeEvents} from '@/lib/phase4-events.mjs';
import {enqueueEmail} from '@/lib/email-queue.mjs';
import {createHash} from 'node:crypto';
export async function GET(req){
 const D=await getDb(),actor=await getUserFromRequest(req,D);
 if(!actor)return json({error:'unauthorized'},401);
 let filter;
 if(['admin','subAdmin'].includes(actor.role))filter={};
 else if(actor.role==='client')filter={clientId:actor.id};
 else if(actor.role==='pro'){
 const pros=await D.collection('pro_profiles').find({userId:actor.id}).toArray();
 filter={proId:{$in:pros.map(p=>p.id)}};
 }else return json({error:'forbidden'},403);
 return json((await D.collection('disputes').find(filter).sort({createdAt:-1}).toArray()).map(stripPwd));
}
export async function POST(req){
 try{
 const D=await getDb(),actor=await getUserFromRequest(req,D);
 if(!actor||!['client','pro'].includes(actor.role))return json({error:'forbidden'},403);
 const {leadId,subject,description}=await req.json();
 if(typeof leadId!=='string'||typeof subject!=='string'||!subject.trim()||subject.length>200||typeof description!=='string'||!description.trim()||description.length>10000)return json({error:'invalid dispute'},400);
 const result=await withDbTransaction(async(D,session)=>{
 const job=await D.collection('jobs').findOne({id:leadId},{session});
 if(!job?.clientId||!job.assignedProId)return null;
 const pro=await D.collection('pro_profiles').findOne({id:job.assignedProId},{session});
 const dispute={id:createHash('sha256').update(JSON.stringify([leadId,actor.id])).digest('hex'),clientId:job.clientId,proId:job.assignedProId,leadId,subject,description,status:'open',resolution:'',createdAt:new Date()};
 if(!pro||!disputeAccess(actor,dispute,pro))return null;
 const write=await D.collection('disputes').updateOne({_id:dispute.id},{$setOnInsert:dispute},{upsert:true,session});
 if(write.upsertedCount&&process.env.TRANSACTIONAL_EMAIL_ENABLED==='true')for(const event of disputeEvents(dispute,pro,'dispute-opened'))await enqueueEmail(D,event,session);
 return stripPwd(await D.collection('disputes').findOne({_id:dispute.id},{session}));
 });
 return result?json({ok:true,dispute:result}):json({error:'forbidden'},403);
 }catch{return json({error:'dispute unavailable'},503);}
}
