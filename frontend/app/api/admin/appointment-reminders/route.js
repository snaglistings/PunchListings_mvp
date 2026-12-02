import {schedulerAuthorized} from '@/lib/scheduler-auth.mjs';
import {db,json} from '@/lib/api-helpers';
import {requireAdmin} from '@/lib/rbac';
import {notifyJobUser} from '@/lib/job-email';
export async function POST(req){
 const D=await db();
 if(!schedulerAuthorized(req.headers.get('authorization'),process.env.EMAIL_SCHEDULER_SECRET)&&!await requireAdmin(req,D))return json({error:'forbidden'},403);
 // Only explicitly stored UTC timestamps; never guess timezone from local date.
 const now=new Date(),until=new Date(now.getTime()+86400000);
 const rows=await D.collection('appointments').find({status:'confirmed',startsAt:{$gt:now,$lte:until}}).sort({startsAt:1}).limit(100).toArray();
 for(const a of rows){
 const current=await D.collection('appointments').findOne({id:a.id,status:'confirmed',startsAt:a.startsAt});
 if(!current)continue;
 const pro=await D.collection('pro_profiles').findOne({id:a.proId});
 const eventId=a.id+':'+a.startsAt.toISOString();
 await notifyJobUser(D,a.clientId,'appointment-reminder',eventId,'/client/dashboard?tab=appointments').catch(()=>{});
 await notifyJobUser(D,pro?.userId,'appointment-reminder',eventId,'/pro/dashboard?tab=schedule').catch(()=>{});
 }
 return json({scanned:rows.length});
}
