import {enqueueEmail} from './email-queue.mjs';
import {sendTransactional} from './transactional-email';
export const jobEmailNames=['new-job-alert','job-match','job-posted','quote-received','quote-accepted','appointment-confirmed','appointment-reminder','new-message','job-completed','review-request'];
export async function notifyJobUser(D,userId,name,eventId,path) {
 if(process.env.TRANSACTIONAL_EMAIL_ENABLED!=='true'||!userId||!jobEmailNames.includes(name)) return;
 const user=await D.collection('users').findOne({id:userId,emailVerified:true});
 if(!user||user.emailPreferences?.[name]!==true) return;
 return enqueueEmail(D,{name,eventId,userId,path});
}
export async function notifyJobPosted(D,job) {
 await notifyJobUser(D,job.clientId,'job-posted',job.id,'/client/dashboard?tab=jobs');
 if(!job.zip||!job.skills?.length) return;
 const keys=job.skills.filter(s=>typeof s==='string').slice(0,50);
 const services=await D.collection('services').find({$or:[{id:{$in:keys}},{slug:{$in:keys}}]}).toArray();
 if(!services.length)return;
 const pros=await D.collection('pro_profiles').find({zip:job.zip,$or:[{services:{$in:services.map(s=>s.slug)}},{serviceIds:{$in:services.map(s=>s.id)}}]}).sort({id:1}).limit(25).toArray();
 for(const pro of pros) {
 const user=await D.collection('users').findOne({id:pro.userId,role:'pro',emailVerified:true});
 if(!user) continue;
 const name=user.emailPreferences?.['job-match']===true?'job-match':'new-job-alert';
 await notifyJobUser(D,user.id,name,job.id,'/pro/dashboard?tab=leads');
 }
}

export async function deliverJobEmail(D,row){
 const user=await D.collection('users').findOne({id:row.userId,emailVerified:true});
 if(!user||user.emailPreferences?.[row.name]!==true)return {status:'skipped'};
 if(row.name==='appointment-reminder'){
 const split=row.eventId.indexOf(':');
 const appointment=await D.collection('appointments').findOne({id:row.eventId.slice(0,split),status:'confirmed',startsAt:new Date(row.eventId.slice(split+1))});
 if(!appointment||appointment.startsAt<=new Date())return {status:'skipped'};
 }
 return sendTransactional({name:row.name,eventId:row.eventId,to:user.email,firstName:user.firstName,path:row.path});
}
