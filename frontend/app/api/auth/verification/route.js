import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {uniqueIdentity} from '@/lib/document-workflow.mjs';
import {uniqueProfile} from '@/lib/core-integrity.mjs';
import {sendEmail} from '@/lib/email';
import {sendSms} from '@/lib/sms';
import {normalizePhone,newChallenge,canSend,checkCode,MAX_ATTEMPTS,contactVerified} from '@/lib/account-verification.mjs';
async function verificationAccount(D,actor){
 if(!actor||!['client','pro'].includes(actor.role))return null;
 const u=await uniqueIdentity(D,'users','id',actor.id);
 if(!u||u.role!==actor.role||u.email!==actor.email||(u.tokenVersion??0)!==(actor.tokenVersion??0)||(u.status!=null&&u.status!=='active'))return null;
 return u;
}
async function verificationProfile(D,user){
 if(user.role==='pro')return uniqueProfile(D,user.id,user.id);
 const c=D.collection('client_profiles'),p=await c.findOne({userId:user.id});
 return p?._id!=null&&!await c.findOne({userId:user.id,_id:{$ne:p._id}})?p:null;
}
const profileFilter=p=>({_id:p._id,id:p.id,userId:p.userId});
const clientPhoneRollbackFailure={error:'Your phone change was not completed, and your profile may not match your account. Please contact support before retrying.'};
const boundChallenge=(r,u)=>r?.accountDocumentId!=null&&String(r.accountDocumentId)===String(u._id)&&r.accountEmail===u.email&&r.accountRole===u.role&&r.accountTokenVersion===(u.tokenVersion??0);
async function restoreClientPhoneProfile(D,profile,destination){
 const filter={...profileFilter(profile),phone:destination};
 const patch=Object.hasOwn(profile,'phone')?{$set:{phone:profile.phone}}:{$unset:{phone:''}};
 const restored=await D.collection('client_profiles').updateOne(filter,patch);
 if(!restored.matchedCount)throw new Error('Client phone profile changed before rollback');
}
function professionalVerificationFilter(profile,channel,field){
 return {...profileFilter(profile),[channel]:profile[channel]??null,[field]:profile[field]??null,[field+'At']:profile[field+'At']??null,[field+'Destination']:profile[field+'Destination']??null};
}
function sameStoredValue(left,right){
 return left instanceof Date&&right instanceof Date?left.getTime()===right.getTime():left===right;
}
async function restoreProfessionalVerificationProfile(D,profile,channel,field,destination,verifiedAt){
 const filter={...profileFilter(profile),[channel]:destination,[field]:true,[field+'At']:verifiedAt,[field+'Destination']:destination};
 const fields=[channel,field,field+'At',field+'Destination'],set={},unset={};
 for(const key of fields){
  if(Object.hasOwn(profile,key))set[key]=profile[key];
  else unset[key]='';
 }
 const restored=await D.collection('pro_profiles').updateOne(filter,{...(Object.keys(set).length?{$set:set}:{}),...(Object.keys(unset).length?{$unset:unset}:{})});
 if(!restored.matchedCount){
  const current=await D.collection('pro_profiles').findOne({_id:profile._id});
  const unchanged=current&&fields.every(key=>Object.hasOwn(current,key)===Object.hasOwn(profile,key)&&(!Object.hasOwn(profile,key)||sameStoredValue(current[key],profile[key])));
  if(unchanged)return;
  throw new Error('Professional verification profile changed before rollback');
 }
}
async function restoreProfessionalVerificationUser(D,user,channel,field,destination,verifiedAt){
 const fields=[field,field+'At',field+'Destination',...(channel==='phone'?['phone']:[])];
 const filter={_id:user._id,id:user.id,role:user.role,email:user.email,status:user.status??null,tokenVersion:user.tokenVersion??null};
 filter[field]=true;
 filter[field+'At']=verifiedAt;
 filter[field+'Destination']=destination;
 if(channel==='phone')filter.phone=destination;
 const set={},unset={};
 for(const key of fields){
  if(Object.hasOwn(user,key))set[key]=user[key];
  else unset[key]='';
 }
 const restored=await D.collection('users').updateOne(filter,{...(Object.keys(set).length?{$set:set}:{}),...(Object.keys(unset).length?{$unset:unset}:{})});
 if(!restored.matchedCount){
  const current=await D.collection('users').findOne({_id:user._id});
  const unchanged=current&&fields.every(key=>Object.hasOwn(current,key)===Object.hasOwn(user,key)&&(!Object.hasOwn(user,key)||sameStoredValue(current[key],user[key])));
  if(unchanged)return;
  throw new Error('Professional verification user changed before rollback');
 }
}
export async function GET(req){
 try{
 const D=await db(),actor=await getUserFromRequest(req,D),user=await verificationAccount(D,actor);
 if(!actor)return json({error:'Sign in to verify your account'},401);
 if(!['client','pro'].includes(actor.role))return json({error:'Homeowner or professional account required'},403);
 if(!user)return json({error:'Account requires review'},401);
 const profile=user.role==='pro'?await verificationProfile(D,user):null;
 return json({role:user.role,email:user.email,phone:user.phone||profile?.phone||'',verifiedEmail:contactVerified(user,'email'),verifiedPhone:contactVerified(user,'phone')});
 }catch{return json({error:'Could not load verification status'},500);}
}
export async function POST(req){
 try{
 const D=await db(),actor=await getUserFromRequest(req,D),user=await verificationAccount(D,actor);
 if(!actor)return json({error:'Sign in to verify your account'},401);
 if(!['client','pro'].includes(actor.role))return json({error:'Homeowner or professional account required'},403);
 if(!user)return json({error:'Account requires review'},401);
 const body=await req.json().catch(()=>({}));
 if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid verification action'},400);
 const {channel,action}=body;
 if(!['email','phone'].includes(channel)||!['send','confirm'].includes(action))return json({error:'Invalid verification action'},400);
 const secret=process.env.JWT_SECRET;
 if(!secret)return json({error:'Verification temporarily unavailable'},503);
 const field=channel==='email'?'verifiedEmail':'verifiedPhone';
 const id=user.role+':'+user.id+':'+channel,col=D.collection('account_verifications'),now=Date.now();
 if(action==='send'){
  const destination=channel==='email'?user.email:normalizePhone(body.phone??user.phone);
  if(typeof destination!=='string'||!destination||destination.length>254)return json({error:'Enter a valid '+channel},400);
  if(contactVerified(user,channel)&&(channel==='email'||normalizePhone(user.phone)===destination)){
   if(user.role==='pro'){
    const p=await verificationProfile(D,user);if(!p)return json({error:'Professional profile requires review'},409);
    const changed=await D.collection('pro_profiles').updateOne(profileFilter(p),{$set:{[channel]:destination,[field]:true,[field+'At']:user[field+'At'],[field+'Destination']:destination}});if(!changed.matchedCount)return json({error:'Profile changed'},409);
  }
   return json({ok:true,alreadyVerified:true});
  }
  const previous=await col.findOne({_id:id});
  if(!canSend(previous,now))return json({error:'Please wait before requesting another code. Maximum five requests per hour.'},429);
  const {code,record}=newChallenge(secret,id,destination,now,previous);
  Object.assign(record,{accountDocumentId:user._id,accountEmail:user.email,accountRole:user.role,accountTokenVersion:user.tokenVersion??0});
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
   const reason=channel==='email'?(result?.mock?'EMAIL_PROVIDER_NOT_CONFIGURED':result?.failureCode||'EMAIL_PROVIDER_UNAVAILABLE'):(result?.mock?'SMS_PROVIDER_NOT_CONFIGURED':'SMS_PROVIDER_UNAVAILABLE');
   await col.updateOne({_id:id,nonce:record.nonce},{$set:{state:'failed',failureCode:reason},$unset:{hash:''}});
   const messages={
    SMS_PROVIDER_NOT_CONFIGURED:'SMS verification is temporarily unavailable. You may continue using other account features.',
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
 if(!boundChallenge(record,user))return json({error:'Account changed. Request a new code.'},409);
 if(channel==='email'&&record.destination!==user.email)return json({error:'Email changed. Request a new code.'},409);
 if(!checkCode(secret,id,record,body.code,now)){
  await col.updateOne({_id:id,nonce:record.nonce,state:'ready',attempts:record.attempts},{$inc:{attempts:1}});
  return json({error:'Incorrect verification code'},400);
 }
 const profile=await verificationProfile(D,user);
 if(user.role==='pro'&&!profile)return json({error:'Professional profile requires review'},409);
 const userBeforeVerification={...user},profileBeforeVerification=profile?{...profile}:null;
 const clientPhoneProfile=user.role==='client'&&channel==='phone'&&profile;
 const verifiedAt=new Date();
 const professionalProfilePatch=user.role==='pro'?{[channel]:record.destination,[field]:true,[field+'At']:verifiedAt,[field+'Destination']:record.destination}:null;
 const filter={_id:userBeforeVerification._id,id:userBeforeVerification.id,role:userBeforeVerification.role,email:userBeforeVerification.email,status:userBeforeVerification.status??null,tokenVersion:userBeforeVerification.tokenVersion??null,...(channel==='phone'?{phone:userBeforeVerification.phone??null}:{})};
 if(professionalProfilePatch){
  filter[field]=userBeforeVerification[field]??null;
  filter[field+'At']=userBeforeVerification[field+'At']??null;
  filter[field+'Destination']=userBeforeVerification[field+'Destination']??null;
 }
 const patch={[field]:true,[field+'At']:verifiedAt,[field+'Destination']:record.destination,...(channel==='phone'?{phone:record.destination}:{})};
 let professionalUserChanged=false;
 if(professionalProfilePatch){
  let saved;
  try{saved=await D.collection('users').updateOne(filter,{$set:patch});}
  catch{
   try{await restoreProfessionalVerificationUser(D,userBeforeVerification,channel,field,record.destination,verifiedAt);}
   catch{console.error('Could not reconcile professional account after verification save failed');return json({error:'Could not safely complete verification. Please contact support before retrying.'},500);}
   return json({error:'Could not save your verification. Your code is still valid; retry with the same code.'},503);
  }
  if(!saved.matchedCount)return json({error:'Account changed. Request another code.'},409);
  professionalUserChanged=true;
 }
 let professionalProfileChanged=false;
 if(clientPhoneProfile){
  // Keep the challenge unclaimed until the profile store accepts the phone.
  const profileFilterBeforeWrite={...profileFilter(profile),phone:profile.phone??null};
  let changed;
  try{changed=await D.collection('client_profiles').updateOne(profileFilterBeforeWrite,{$set:{phone:record.destination}});}
  catch{return json({error:'Could not save your phone number. Your verification code is still valid; retry with the same code.'},503);}
  if(!changed.matchedCount)return json({error:'Profile changed; reload verification status'},409);
 }
 if(professionalProfilePatch){
  let changed;
  try{changed=await D.collection('pro_profiles').updateOne(professionalVerificationFilter(profileBeforeVerification,channel,field),{$set:professionalProfilePatch});}
  catch{
   let reconciliationFailed=false;
   try{await restoreProfessionalVerificationProfile(D,profileBeforeVerification,channel,field,record.destination,professionalProfilePatch[field+'At']);}
   catch{reconciliationFailed=true;}
   if(professionalUserChanged){
    try{await restoreProfessionalVerificationUser(D,userBeforeVerification,channel,field,record.destination,verifiedAt);}
    catch{reconciliationFailed=true;}
   }
   if(reconciliationFailed){console.error('Could not reconcile professional verification after profile save failed');return json({error:'Could not safely complete verification. Please contact support before retrying.'},500);}
   return json({error:'Could not save your verification. Your code is still valid; retry with the same code.'},503);
  }
  if(!changed.matchedCount){
   if(professionalUserChanged){
    try{await restoreProfessionalVerificationUser(D,userBeforeVerification,channel,field,record.destination,verifiedAt);}
    catch{console.error('Could not restore professional account after profile changed');return json({error:'Could not safely complete verification. Please contact support before retrying.'},500);}
   }
   return json({error:'Profile changed; reload verification status'},409);
  }
  professionalProfileChanged=true;
 }
 const claimed=await col.updateOne({_id:id,nonce:record.nonce,state:'ready',attempts:record.attempts,expiresAt:{$gt:new Date(Date.now())}},{$set:{state:'used'},$unset:{hash:''}});
 if(!claimed.matchedCount){
  if(clientPhoneProfile){
   try{await restoreClientPhoneProfile(D,profile,record.destination);}
   catch{
    console.error('Could not restore client profile after phone confirmation failed');
    return json(clientPhoneRollbackFailure,500);
   }
  }
  let reconciliationFailed=false;
  if(professionalProfileChanged){
   try{await restoreProfessionalVerificationProfile(D,profileBeforeVerification,channel,field,record.destination,professionalProfilePatch[field+'At']);}
   catch{reconciliationFailed=true;}
  }
  if(professionalUserChanged){
   try{await restoreProfessionalVerificationUser(D,userBeforeVerification,channel,field,record.destination,verifiedAt);}
   catch{reconciliationFailed=true;}
  }
  if(reconciliationFailed){console.error('Could not restore professional verification after claim failed');return json({error:'Could not safely complete verification. Please contact support before retrying.'},500);}
  return json({error:'Code already used or changed. Request another code.'},409);
 }
 if(!(new Date(record.expiresAt).getTime()>Date.now())){
  if(clientPhoneProfile){
   try{await restoreClientPhoneProfile(D,profile,record.destination);}
   catch{
    console.error('Could not restore client profile after phone confirmation failed');
    return json(clientPhoneRollbackFailure,500);
   }
  }
  let reconciliationFailed=false;
  if(professionalProfileChanged){
   try{await restoreProfessionalVerificationProfile(D,profileBeforeVerification,channel,field,record.destination,professionalProfilePatch[field+'At']);}
   catch{reconciliationFailed=true;}
  }
  if(professionalUserChanged){
   try{await restoreProfessionalVerificationUser(D,userBeforeVerification,channel,field,record.destination,verifiedAt);}
   catch{reconciliationFailed=true;}
  }
  if(reconciliationFailed){console.error('Could not restore professional verification after expiration');return json({error:'Could not safely complete verification. Please contact support before retrying.'},500);}
  return json({error:'Code expired or unavailable. Request a new code.'},400);
 }
 if(!professionalProfilePatch){
  let saved;
  try{saved=await D.collection('users').updateOne(filter,{$set:patch});}
  catch(error){
   if(clientPhoneProfile){
    try{await restoreClientPhoneProfile(D,profile,record.destination);}
    catch{
     console.error('Could not restore client profile after phone confirmation failed');
     return json(clientPhoneRollbackFailure,500);
    }
   }
   throw error;
  }
  if(!saved.matchedCount){
   if(clientPhoneProfile){
    try{await restoreClientPhoneProfile(D,profile,record.destination);}
    catch{
     console.error('Could not restore client profile after phone confirmation failed');
     return json(clientPhoneRollbackFailure,500);
    }
   }
   return json({error:'Account changed. Request another code.'},409);
  }
 }
 return json({ok:true,verified:true});
 }catch{return json({error:'Could not complete verification. Please retry.'},500);}
}
