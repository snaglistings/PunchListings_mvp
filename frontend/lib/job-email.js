import {sendTransactional} from './transactional-email';
export const jobEmailNames=['new-job-alert','job-match','job-posted','quote-received','quote-accepted','appointment-confirmed','appointment-reminder','new-message','job-completed','review-request'];
export async function notifyJobUser(D,userId,name,eventId,path) {
 if(process.env.TRANSACTIONAL_EMAIL_ENABLED!=='true'||!userId||!jobEmailNames.includes(name)) return;
 const user=await D.collection('users').findOne({id:userId,emailVerified:true});
 if(!user||user.emailPreferences?.[name]!==true) return;
 return sendTransactional({name,eventId,to:user.email,firstName:user.firstName,path});
}
export async function notifyJobPosted(D,job) {
 await notifyJobUser(D,job.clientId,'job-posted',job.id,'/client/dashboard?tab=jobs');
 if(!job.zip||!job.skills?.length) return;
 const pros=await D.collection('pro_profiles').find({zip:job.zip,services:{$in:job.skills}}).limit(25).toArray();
 for(const pro of pros) {
 const user=await D.collection('users').findOne({id:pro.userId,role:'pro',emailVerified:true});
 if(!user) continue;
 const name=user.emailPreferences?.['job-match']===true?'job-match':'new-job-alert';
 await notifyJobUser(D,user.id,name,job.id,'/pro/dashboard?tab=leads');
 }
}
