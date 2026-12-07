import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicJob} from '@/lib/core-integrity.mjs';
import {db,json,stripPwd} from '@/lib/api-helpers';
import {uniqueScheduleRecord,calendarProfessional} from '@/lib/schedule-security.mjs';
import {lifecycleIntent} from '@/lib/lifecycle-email.mjs';
import {v4 as uuid} from 'uuid';
export async function GET(req,{params}){
 try{
  const {id}=await params,D=await db(),job=await uniqueScheduleRecord(D,'jobs',id);
  if(!job)return json({error:'not found'},404);
  const actor=await actorFrom(req,D);
  if(isAdmin(actor)||ownsJob(actor,job)||(job.assignedProId&&(await ownedProfile(D,actor,job.assignedProId))?.id===job.assignedProId))return json(stripPwd(job));
  return job.status==='open'?json(publicJob(job)):json({error:'not found'},404);
 }catch{return json({error:'Job operation failed'},500);}
}
const HIRE=['accepted','hired'];
async function change(req,params,deleting=false){
 try{
  const {id}=await params,D=await db(),job=await uniqueScheduleRecord(D,'jobs',id);
  if(!job)return json({error:'job not found'},404);
  if(!ownsJob(await actorFrom(req,D),job))return json({error:'forbidden'},403);
  const body=deleting?{status:'cancelled'}:await req.json().catch(()=>null);
  if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid request'},400);
  const {status,proId}=body;
  if(!['accepted','hired','completed','cancelled','open','assigned'].includes(status))return json({error:'invalid status'},400);
  if(['completed','cancelled'].includes(job.status))return json({error:'Job closed'},deleting?400:409);
  if(proId!==undefined&&proId!==null&&(typeof proId!=='string'||!proId.trim()))return json({error:'invalid professional'},400);
  if(status==='completed'&&(!['assigned','accepted','hired','in_progress'].includes(job.status)||!job.assignedProId||(proId&&proId!==job.assignedProId)))return json({error:'Completion requires an existing assigned job'},409);
  if(job.assignedProId&&proId&&proId!==job.assignedProId)return json({error:'Cannot change assigned professional'},409);
  const assigned=proId||job.assignedProId;
  const pro=assigned?await calendarProfessional(D,assigned):null;
  if(proId&&!pro)return json({error:'invalid professional'},400);
  if(assigned&&!pro)return json({error:'Professional identity requires review'},409);
  if([...HIRE,'assigned'].includes(status)&&!assigned)return json({error:'Professional required'},400);
  if(status==='open'&&assigned)return json({error:'Assigned job cannot be reopened'},409);
  if(status===job.status)return json({ok:true,job:stripPwd(job),alreadyApplied:true});
  const now=new Date(),patch={status,updatedAt:now};
  if(proId)patch.assignedProId=proId;
  if(status==='completed')patch.completedAt=now;
  if(status==='cancelled')patch.cancelledAt=now;
  const intent=await lifecycleIntent(D,'jobs',{...job,assignedProId:assigned},status,now);
  if(intent&&intent.revision!==job.lifecycleEmailIntent?.revision){Object.assign(patch,{lifecycleEmailIntent:intent,lifecycleEmailPending:true});}
  const changed=await D.collection('jobs').updateOne({_id:job._id,id,clientId:job.clientId,status:job.status,assignedProId:job.assignedProId??null,updatedAt:job.updatedAt??null},{$set:patch,...(intent&&intent.revision!==job.lifecycleEmailIntent?.revision?{$unset:{lifecycleEmailNextAt:1,lifecycleEmailError:1}}:{})});
  if(!changed.matchedCount)return json({error:'Job changed; reload'},409);
  // Preserve in-app notices; email is exclusively the versioned lifecycle outbox.
  const notices=[];
  if(HIRE.includes(status)&&!HIRE.includes(job.status)&&pro){
   notices.push({userId:pro.userId,type:'hired',title:"You've Been Hired!",link:'/pro/dashboard?tab=leads'});
   notices.push({userId:job.clientId,type:'job_accepted',title:'Your job has been accepted',link:'/client/dashboard?tab=jobs'});
  }
  if(status==='cancelled'&&pro)notices.push({userId:pro.userId,type:'job_cancelled',title:'Job cancelled',link:'/pro/dashboard?tab=leads'});
  for(const n of notices){try{await D.collection('notifications').insertOne({...n,id:uuid(),body:'Open your dashboard to review the job.',read:false,createdAt:now});}catch{}}
  const updated=await D.collection('jobs').findOne({_id:job._id,id,clientId:job.clientId});
  return updated?json({ok:true,job:stripPwd(updated)}):json({error:'Job changed; reload'},409);
 }catch{return json({error:'Job operation failed'},500);}
}
export const PATCH=(req,{params})=>change(req,params);
export const DELETE=(req,{params})=>change(req,params,true);
