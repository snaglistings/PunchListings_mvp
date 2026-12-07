import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicJob} from '@/lib/core-integrity.mjs';
import {db,json,stripPwd} from '@/lib/api-helpers';
import {v4 as uuidv4} from 'uuid';
import {oneJobRecord,prepareJobLifecycle} from '@/lib/job-lifecycle-email.mjs';
export async function GET(req,{params}){
 try{const {id}=await params,D=await db(),j=await oneJobRecord(D,'jobs',{id});if(!j)return json({error:'not found'},404);const actor=await actorFrom(req,D);if(isAdmin(actor)||ownsJob(actor,j)||(j.assignedProId&&await ownedProfile(D,actor,j.assignedProId)))return json(stripPwd(j));return j.status==='open'?json(publicJob(j)):json({error:'not found'},404);}catch{return json({error:'Job operation failed'},500);}
}
const HIRE=['accepted','hired','assigned'],allowed=[...HIRE,'completed','cancelled','open'];
async function transition(req,params,deleting=false){
 try{
  const {id}=await params,body=deleting?{status:'cancelled'}:await req.json().catch(()=>null);
  if(!body||typeof body!=='object'||Array.isArray(body)||!allowed.includes(body.status))return json({error:'Invalid status'},400);
  const {status,proId}=body,D=await db(),j=await oneJobRecord(D,'jobs',{id});
  if(!j)return json({error:'Job not found or ambiguous'},404);
  if(!ownsJob(await actorFrom(req,D),j))return json({error:'Forbidden'},403);
  if(['completed','cancelled'].includes(j.status))return json({error:'Job closed'},deleting?400:409);
  if(proId!=null&&(typeof proId!=='string'||!proId||proId.length>255))return json({error:'Invalid professional'},400);
  if(j.assignedProId&&proId&&j.assignedProId!==proId)return json({error:'Cannot change assigned professional'},409);
  if(proId&&!HIRE.includes(status)&&proId!==j.assignedProId)return json({error:'Cannot assign professional in this transition'},409);
  const assigned=proId||j.assignedProId||null;
  if(status==='completed'&&(!['assigned','accepted','hired','in_progress'].includes(j.status)||!j.assignedProId))return json({error:'Completion requires an existing assigned job'},409);
  if(HIRE.includes(status)&&!assigned)return json({error:'Professional required'},400);
  if(status==='open'&&assigned)return json({error:'Assigned job cannot be reopened'},409);
  if(j.status===status&&(j.assignedProId??null)===assigned)return json({ok:true,job:stripPwd(j)});
  const now=new Date();let lifecycle;try{lifecycle=await prepareJobLifecycle(D,j,status,assigned,now);}catch{return json({error:'Job participant identity unavailable'},409);}
  const patch={status,updatedAt:now,...(assigned?{assignedProId:assigned}:{}),...(status==='completed'?{completedAt:now}:status==='cancelled'?{cancelledAt:now}:{})};
  const events=lifecycle.events,guard={_id:j._id,id:j.id,clientId:j.clientId,status:j.status,assignedProId:j.assignedProId??null,updatedAt:j.updatedAt??null,jobLifecycleRevision:j.jobLifecycleRevision??null};
  const op={$set:{...patch,...(events.length?{jobLifecyclePending:true}:{})},...(events.length?{$push:{jobLifecycleEvents:{$each:events}},$inc:{jobLifecycleRevision:1}}:{})};
  const result=await D.collection('jobs').updateOne(guard,op);if(result.matchedCount!==1)return json({error:'Job changed; reload'},409);
  const titles={'job-hired':"You've been hired",'job-accepted':'Your job has been accepted','job-cancelled':'Job cancelled','job-completed':'Job completed','review-request':'Share your experience'};
  if(events.length)await D.collection('notifications').insertMany(events.map(e=>({id:uuidv4(),userId:e.userId,type:e.name.replaceAll('-','_'),title:titles[e.name],body:'Open your account to view the job update.',link:e.recipientRole==='client'?'/client/dashboard?tab=requests':'/pro/dashboard?tab=leads',read:false,createdAt:now}))).catch(()=>{});
  const updated=await D.collection('jobs').findOne({_id:j._id,id:j.id,clientId:j.clientId});return json({ok:true,job:stripPwd(updated)});
 }catch{return json({error:'Job operation failed'},500);}
}
export function PATCH(req,{params}){return transition(req,params);}
export function DELETE(req,{params}){return transition(req,params,true);}
