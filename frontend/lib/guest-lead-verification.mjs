import {randomBytes,createHmac,timingSafeEqual} from 'node:crypto';
import {assertRuntime} from './build-safety.mjs';
const validEmail=s=>typeof s==='string'&&s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)&&!/[\r\n]/.test(s);
const validId=s=>typeof s==='string'&&/^[0-9a-f-]{36}$/i.test(s);
const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
export const MAX_GUEST_VERIFY_ATTEMPTS=5;
const mac=(secret,value)=>createHmac('sha256',secret).update(JSON.stringify(value)).digest('hex');
export function validLeadContact(b){return !!b&&typeof b==='object'&&typeof b.name==='string'&&b.name.trim().length>0&&b.name.length<=200&&validEmail(b.email?.trim?.())&&typeof b.phone==='string'&&b.phone.trim().length>=7&&b.phone.length<=40&&typeof b.zip==='string'&&/^\d{5}$/.test(b.zip)&&typeof b.details==='string'&&b.details.trim().length>0&&b.details.length<=10000;}
export function guestVerificationEnabled(env=process.env){
 if(env.APP_ENV!=='production'||env.NODE_ENV!=='production'||env.GUEST_LEAD_VERIFICATION_ENABLED!=='true'||!env.RESEND_API_KEY||!env.RESEND_FROM_EMAIL||typeof env.GUEST_LEAD_VERIFICATION_SECRET!=='string'||env.GUEST_LEAD_VERIFICATION_SECRET.length<32)return false;
 try{const u=new URL(env.APP_ORIGIN);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
}
export function stagingGuestTestEnabled(env=process.env){
 if(env.APP_ENV!=='staging'||env.NODE_ENV==='production'||env.GUEST_LEAD_STAGING_TEST_BOUNDARY!=='isolated-sink'||env.RESEND_API_KEY||env.TWILIO_ACCOUNT_SID||typeof env.GUEST_LEAD_VERIFICATION_SECRET!=='string'||env.GUEST_LEAD_VERIFICATION_SECRET.length<32)return false;
 try{const u=new URL(env.APP_ORIGIN||'http://127.0.0.1:5000');return ['http:','https:'].includes(u.protocol)&&['127.0.0.1','localhost'].includes(u.hostname)&&!u.username&&!u.password;}catch{return false;}
}
async function takeRate(D,key,limit,now){
 const c=D.collection('login_attempts'),bucket=Math.floor(+now/600000),identifier='guest-lead:'+key+':'+bucket;
 try{await c.insertOne({_id:identifier,identifier,failedCount:1,createdAt:now});return true;}catch(e){if(e.code!==11000)throw e;}
 const r=await c.updateOne({_id:identifier,identifier,failedCount:{$lt:limit}},{$inc:{failedCount:1}});
 return r.modifiedCount===1;
}
export async function issueGuestChallenge(D,lead,env=process.env,now=new Date()){
 assertRuntime('Guest lead verification',env);
 if(!validId(lead?.id)||!validEmail(lead.email)||lead.clientId!==null||lead.status!=='pending_verification'||lead.consent!==true||typeof env.GUEST_LEAD_VERIFICATION_SECRET!=='string'||env.GUEST_LEAD_VERIFICATION_SECRET.length<32)throw Error('Invalid guest lead challenge');
 const secret=env.GUEST_LEAD_VERIFICATION_SECRET,recipient=mac(secret,['rate',lead.email]);
 if(!await takeRate(D,recipient,1,now)||!await takeRate(D,'global',20,now))return null;
 const token=randomBytes(32).toString('base64url');
 return {token,record:{version:1,state:'sending',destination:lead.email,hash:mac(secret,['guest-lead',lead.id,lead.email,token]),attempts:0,expiresAt:new Date(+now+1800000)}};
}
export async function sendGuestChallenge(D,lead,challenge,deliver,env=process.env){
 const stagingTest=stagingGuestTestEnabled(env);
 if(!guestVerificationEnabled(env)&&!stagingTest)return false;
 const origin=stagingTest?(env.APP_ORIGIN||'http://127.0.0.1:5000'):env.APP_ORIGIN;
 const c=D.collection('leads'),url=new URL('/verify-guest-lead',origin);
 url.hash=new URLSearchParams({id:lead.id,token:challenge.token}).toString();
 let result;try{result=await deliver({to:lead.email,subject:'Verify your PunchListings service request',body:'Confirm your request within 30 minutes: '+url.href,sensitive:true,stagingTest});}catch{}
 const accepted=stagingTest
  ?(result?.status==='staging_sink'&&result.mock===true&&typeof result.msgId==='string'&&result.msgId.startsWith('staging-sink:'))
  :(result?.status==='sent'&&result.mock===false&&typeof result.msgId==='string'&&!!result.msgId.trim());
 const changed=await c.updateOne({id:lead.id,status:'pending_verification',email:lead.email,'guestVerification.hash':challenge.record.hash,'guestVerification.state':'sending'},accepted?{$set:{'guestVerification.state':'ready'}}:{$set:{'guestVerification.state':'failed'},$unset:{'guestVerification.hash':1}});
 return accepted&&changed.matchedCount===1;
}
export async function verifyGuestLead(D,id,token,snapshot,env=process.env,now=new Date()){
 assertRuntime('Guest lead publication',env);
 if(!validId(id)||!tokenPattern.test(token)||typeof env.GUEST_LEAD_VERIFICATION_SECRET!=='string'||env.GUEST_LEAD_VERIFICATION_SECRET.length<32)return false;
 const c=D.collection('leads'),rows=await c.find({id}).limit(2).toArray(),l=rows[0],g=l?.guestVerification;
 if(rows.length!==1||l._id==null||l.clientId!==null||l.status!=='pending_verification'||l.consent!==true||g?.version!==1||g.state!=='ready'||g.destination!==l.email||!(g.expiresAt instanceof Date)||g.expiresAt<=now||! /^[a-f0-9]{64}$/.test(g.hash??'')||(g.attempts||0)>=MAX_GUEST_VERIFY_ATTEMPTS)return false;
 const expected=mac(env.GUEST_LEAD_VERIFICATION_SECRET,['guest-lead',l.id,l.email,token]);
 if(!timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(g.hash,'hex'))){
  const nextAttempts=(g.attempts||0)+1;
  await c.updateOne(
   {_id:l._id,id:l.id,'guestVerification.hash':g.hash,'guestVerification.state':'ready'},
   nextAttempts>=MAX_GUEST_VERIFY_ATTEMPTS
    ?{$set:{'guestVerification.attempts':nextAttempts,'guestVerification.state':'locked','guestVerification.lockedAt':now},$unset:{'guestVerification.hash':1}}
    :{$inc:{'guestVerification.attempts':1}}
  );
  return false;
 }
 const recipients=await snapshot(D,l);
 const result=await c.updateOne({_id:l._id,id:l.id,clientId:null,status:'pending_verification',email:l.email,consent:true,'guestVerification.hash':g.hash,'guestVerification.state':'ready','guestVerification.expiresAt':{$gt:now},$or:[{'guestVerification.attempts':{$lt:MAX_GUEST_VERIFY_ATTEMPTS}},{'guestVerification.attempts':{$exists:false}}]},{$set:{status:'active',verifiedEmail:true,'guestVerification.state':'verified','guestVerification.verifiedAt':now,leadPublishedAt:now,leadEmailIntentVersion:1,leadEmailRecipients:recipients},$unset:{'guestVerification.hash':1}});
 return result.matchedCount===1;
}
export const verifiedGuestEmail=l=>l?.guestVerification?.version===1&&l.guestVerification.state==='verified'&&l.guestVerification.destination===l.email&&l.guestVerification.verifiedAt instanceof Date;
