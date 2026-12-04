import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {sendEmail} from '@/lib/email';
import {sendSms} from '@/lib/sms';
import {normalizePhone,newChallenge,canSend,checkCode,MAX_ATTEMPTS} from '@/lib/account-verification.mjs';
export async function GET(req){
 try{
 const D=await db(),user=await getUserFromRequest(req,D);
 if(!user)return json({error:'Sign in to verify your account'},401);
 if(user.role!=='client')return json({error:'Homeowner account required'},403);
 return json({email:user.email,phone:user.phone||'',verifiedEmail:user.verifiedEmail===true,verifiedPhone:user.verifiedPhone===true});
 }catch{return json({error:'Could not load verification status'},500);}
}
export async function POST(req){
 try{
 const D=await db(),user=await getUserFromRequest(req,D);
 if(!user)return json({error:'Sign in to verify your account'},401);
 if(user.role!=='client')return json({error:'Homeowner account required'},403);
 const body=await req.json().catch(()=>({}));
 const {channel,action}=body;
 if(!['email','phone'].includes(channel)||!['send','confirm'].includes(action))return json({error:'Invalid verification action'},400);
 const secret=process.env.JWT_SECRET;
 if(!secret)return json({error:'Verification temporarily unavailable'},503);
 const field=channel==='email'?'verifiedEmail':'verifiedPhone';
 const id='client:'+user.id+':'+channel,col=D.collection('account_verifications'),now=Date.now();
 if(action==='send'){
  const destination=channel==='email'?user.email:normalizePhone(body.phone??user.phone);
  if(typeof destination!=='string'||!destination||destination.length>254)return json({error:'Enter a valid '+channel},400);
  if(user[field]===true&&(channel==='email'||normalizePhone(user.phone)===destination))return json({ok:true,alreadyVerified:true});
  const previous=await col.findOne({_id:id});
  if(!canSend(previous,now))return json({error:'Please wait before requesting another code. Maximum five requests per hour.'},429);
  const {code,record}=newChallenge(secret,id,destination,now,previous);
  // Compare-and-swap prevents simultaneous requests from bypassing cooldown.
  try{
   if(previous){const changed=await col.updateOne({_id:id,nonce:previous.nonce},{$set:record});if(!changed.matchedCount)return json({error:'Verification request already in progress'},429);}
   else await col.insertOne({_id:id,...record});
  }catch(e){if(e.code===11000)return json({error:'Verification request already in progress'},429);throw e;}
  let result;
  try{
   const message='Your PunchListings verification code is '+code+'. It expires in 10 minutes. Do not share it.';
   result=channel==='email'?await sendEmail({to:destination,subject:'PunchListings account verification',body:message,sensitive:true}):await sendSms({to:destination,body:message,sensitive:true});
  }catch{}
  const accepted=channel==='email'?result?.status==='sent'&&!!result?.msgId:['accepted','queued','sending','sent','delivered'].includes(result?.status)&&!!result?.sid;
  if(!accepted||result.mock){
   const reason=channel==='email'?(result?.mock?'EMAIL_PROVIDER_NOT_CONFIGURED':result?.failureCode||'EMAIL_PROVIDER_UNAVAILABLE'):'SMS_PROVIDER_UNAVAILABLE';
   await col.updateOne({_id:id,nonce:record.nonce},{$set:{state:'failed',failureCode:reason},$unset:{hash:''}});
   const messages={
    EMAIL_PROVIDER_NOT_CONFIGURED:'Email verification is not configured. Ask support to enable the email provider.',
    EMAIL_PROVIDER_AUTH_FAILED:'Email provider authentication failed. Please contact support.',
    EMAIL_CONFIGURATION_OR_REQUEST_REJECTED:'Email provider rejected the sender or request configuration. Please contact support.',
    EMAIL_PROVIDER_LIMIT:'Email provider limit reached. Try again later.',
    EMAIL_PROVIDER_REJECTED:'Email provider rejected the verification message. Please contact support.'
   };
   return json({error:messages[reason]||(channel==='email'?'Email verification temporarily unavailable. Please contact support.':'SMS verification delivery unavailable. Please contact support.'),code:reason},503);
  }
  const ready=await col.updateOne({_id:id,nonce:record.nonce,state:'sending'},{$set:{state:'ready'}});
  if(!ready.matchedCount)return json({error:'Code superseded. Request a new code.'},409);
  return json({ok:true,expiresIn:600});
 }
 const record=await col.findOne({_id:id});
 if(!record||record.state!=='ready'||record.attempts>=MAX_ATTEMPTS||!(new Date(record.expiresAt).getTime()>now))return json({error:'Code expired or unavailable. Request a new code.'},400);
 if(channel==='email'&&record.destination!==user.email)return json({error:'Email changed. Request a new code.'},409);
 if(!checkCode(secret,id,record,body.code,now)){
  await col.updateOne({_id:id,nonce:record.nonce,state:'ready',attempts:record.attempts},{$inc:{attempts:1}});
  return json({error:'Incorrect verification code'},400);
 }
 const claimed=await col.updateOne({_id:id,nonce:record.nonce,state:'ready',attempts:record.attempts,expiresAt:{$gt:new Date(now)}},{$set:{state:'used'},$unset:{hash:''}});
 if(!claimed.matchedCount)return json({error:'Code already used or changed. Request another code.'},409);
 const filter={id:user.id,role:'client',email:user.email,...(channel==='phone'?{phone:user.phone??null}:{})};
 const patch={[field]:true,[field+'At']:new Date(),...(channel==='phone'?{phone:record.destination}:{})};
 const saved=await D.collection('users').updateOne(filter,{$set:patch});
 if(!saved.matchedCount)return json({error:'Account changed. Request another code.'},409);
 if(channel==='phone')await D.collection('client_profiles').updateOne({userId:user.id},{$set:{phone:record.destination}});
 return json({ok:true,verified:true});
 }catch{return json({error:'Could not complete verification. Please retry.'},500);}
}
