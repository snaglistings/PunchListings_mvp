import {generateResetToken,hashToken} from './auth-security';
import {allowAuthEmail} from './auth-email-rate.mjs';
import {sendTransactional} from './transactional-email';
export async function issueVerification(D,user) {
 if(process.env.TRANSACTIONAL_EMAIL_ENABLED!=='true'||user.emailVerified===true) return;
 if(!await allowAuthEmail(D,'verify',user.email)) return;
 const token=generateResetToken(), tokenHash=hashToken(token);
 const c=D.collection('email_verification_tokens');
 await c.createIndex({expiresAt:1},{expireAfterSeconds:0});
 await c.insertOne({_id:tokenHash,userId:user.id,email:user.email,expiresAt:new Date(Date.now()+3600000)});
 return sendTransactional({name:'email-verification',eventId:tokenHash,to:user.email,firstName:user.firstName,path:'/verify-email#token='+token});
}
