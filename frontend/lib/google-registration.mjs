// Server-only Google registration. Transaction is mandatory; no non-atomic fallback.
import {randomUUID} from 'node:crypto';
import {googleIdentityKey} from './google-linked-account.mjs';
import {POLICY_SLUGS,policyView,acceptancePatch} from './legal-policies.mjs';
const deny=()=>{throw Error('GOOGLE_REGISTRATION_REJECTED');};
const text=(v,max)=>{if(v==null)return '';if(typeof v!=='string'||v.length>max||/[\x00-\x1f\x7f]/.test(v))deny();return v.trim();};
export function googleRegistrationInput(input){
  if(!input||!['client','pro'].includes(input.role)||!input.agreements||typeof input.agreements!=='object'||Array.isArray(input.agreements))deny();
  if(Object.keys(input).some(k=>!['role','agreements','name','phone','businessName','zip','referralCode'].includes(k)))deny();
  const agreements=Object.fromEntries(POLICY_SLUGS.map(k=>[k,input.agreements[k]]));
  if(Object.keys(input.agreements).length!==3||Object.values(agreements).some(v=>typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v)))deny();
  const role=input.role,name=text(input.name,120),phone=text(input.phone,40),businessName=text(input.businessName,160),zip=text(input.zip,5),referralCode=text(input.referralCode,36).toUpperCase();
  if((zip&&!/^\d{5}$/.test(zip))||(referralCode&&!/^PRO-[A-Z0-9]{5,32}$/.test(referralCode))||(role==='client'&&(businessName||referralCode)))deny();
  return {role,agreements,name,phone,businessName,zip,referralCode};
}
export async function registrationPolicies(D,session){
  const rows=await D.collection('cms_pages').find({slug:{$in:POLICY_SLUGS}},{session}).toArray();
  if(POLICY_SLUGS.some(slug=>rows.filter(r=>r.slug===slug).length>1))deny();
  return POLICY_SLUGS.map(slug=>policyView(slug,rows.find(r=>r.slug===slug)));
}
export async function assertGoogleRegistrationIndexes(D){
  for(const [name,field] of [['users','email'],['client_profiles','userId'],['pro_profiles','userId']]){
    const indexes=await D.collection(name).listIndexes().toArray();
    if(!indexes.some(i=>i.unique===true&&Object.keys(i.key).length===1&&i.key[field]===1&&!i.sparse&&!i.partialFilterExpression&&!i.hidden))deny();
  }
  // Must exist before request execution; no implicit collection provisioning.
  const indexes=await D.collection('google_registration_referrals').listIndexes().toArray();
  if(!indexes.some(i=>i.name==='_id_'&&i.key._id===1))deny();
}
export function registrationRecords(input,identity,{passwordHash,location,now=new Date(),userId=randomUUID(),profileId=randomUUID()}={}){
  const f=googleRegistrationInput(input);
  googleIdentityKey(identity);
  if(typeof identity.email!=='string'||identity.email.length>254||identity.email!==identity.email.trim().toLowerCase()||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.email)||typeof passwordHash!=='string'||!passwordHash.startsWith('$2'))deny();
  const name=f.name||identity.email;
  const user={id:userId,name,email:identity.email,password:passwordHash,role:f.role,status:'active',tokenVersion:0,verifiedEmail:false,verifiedPhone:false,isModerator:false,createdAt:now,welcomeEmailIntent:{version:1,revision:userId,at:now,role:f.role,destination:identity.email},welcomeEmailPending:true};
  if(f.phone)user.phone=f.phone;
  const profile=f.role==='client'?{
    id:profileId,userId,firstName:'',lastName:'',street:'',address2:'',city:'',state:'',zipcode:f.zip,phone:f.phone,email:identity.email,inspirationImages:[],favorites:[],moodboard:[]
  }:{
    id:profileId,userId,businessName:f.businessName||name,ownerName:name,firstName:'',lastName:'',phone:f.phone,email:identity.email,
    street:'',city:'',state:'',zipcode:f.zip,businessStreet:'',businessCity:'',businessState:'',businessZipcode:f.zip,businessPhone:'',businessEmail:'',profileImage:'',businessImage:'',sameAsHomeAddress:false,avatarUrl:'',
    bio:'Welcome to Punchlistings!',services:[],serviceIds:[],zip:f.zip||'30303',lat:location?.lat,lng:location?.lng,hourlyRate:75,rating:0,reviewsCount:0,hireCount:0,badges:['Rising Star'],portfolio:[],verifiedPhone:false,verifiedEmail:false,responseHours:24,completeness:40,credits:20,proInsurances:[],proLicenses:[],proCertificates:[],createdAt:now
  };
  if(f.role==='pro'&&(!Number.isFinite(profile.lat)||!Number.isFinite(profile.lng)))deny();
  return {user,profile};
}
export async function registerGoogleAccount(D,session,{input,identity,passwordHash,location,now=new Date()}){
  if(!session||typeof session.inTransaction!=='function'||!session.inTransaction())deny();
  const f=googleRegistrationInput(input),key=googleIdentityKey(identity);
  const policies=await registrationPolicies(D,session),accepted=acceptancePatch(f.agreements,policies,now);
  if(!accepted)deny();
  // Exact normalized email plus case-insensitive legacy collision check. Never silently link.
  const escaped=identity.email.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
  if(await D.collection('users').findOne({email:{$regex:'^'+escaped+'$',$options:'i'}},{session})||
    await D.collection('google_auth_identities').findOne({_id:key},{session}))deny();
  const {user,profile}=registrationRecords(f,identity,{passwordHash,location,now});
  Object.assign(user,accepted,{policyAcceptanceHistory:policies.map(p=>({slug:p.slug,version:p.version,at:now}))});
  for(const p of policies)await D.collection('policy_versions').updateOne({_id:p.version},{$setOnInsert:{...p,archivedAt:now}},{upsert:true,session});
  const inserted=await D.collection('users').insertOne(user,{session});
  const insertedProfile=await D.collection(f.role==='pro'?'pro_profiles':'client_profiles').insertOne(profile,{session});
  await D.collection('google_auth_identities').insertOne({_id:key,issuer:identity.issuer,subject:identity.subject,userId:user.id,userRecordId:inserted.insertedId,accountTokenVersion:0,status:'linked',revokedAt:null,linkedAt:now},{session});
  if(f.referralCode)await D.collection('google_registration_referrals').insertOne({_id:user.id,userId:user.id,profileId:profile.id,userRecordId:inserted.insertedId,profileRecordId:insertedProfile.insertedId,code:f.referralCode,status:'pending',attempts:0,createdAt:now},{session});
  return {...user,_id:inserted.insertedId};
}
// Explicit bounded recovery; shares existing idempotent referral ledger. No automatic worker startup.
export async function recoverGoogleRegistrationReferral(D,userId,redeem){
  const intents=D.collection('google_registration_referrals'),row=await intents.findOne({_id:userId,status:'pending'});
  if(!row)return false;
  const users=await D.collection('users').find({id:row.userId}).limit(2).toArray();
  const profiles=await D.collection('pro_profiles').find({id:row.profileId}).limit(2).toArray();
  const same=(a,b)=>a!=null&&b!=null&&(a===b||(typeof a.equals==='function'&&a.equals(b)));
  if(row.userId!==userId||users.length!==1||users[0].role!=='pro'||(users[0].status!=null&&users[0].status!=='active')||profiles.length!==1||profiles[0].userId!==userId||
    !same(users[0]._id,row.userRecordId)||!same(profiles[0]._id,row.profileRecordId)||!/^PRO-[A-Z0-9]{5,32}$/.test(row.code))deny();
  await redeem(D,users[0],row.profileId,row.code,{userRecordId:row.userRecordId,profileRecordId:row.profileRecordId});
  await intents.updateOne({_id:userId,status:'pending',profileId:row.profileId,code:row.code},{$set:{status:'completed',completedAt:new Date()},$unset:{nextAttemptAt:1,lastError:1}});
  return true;
}
