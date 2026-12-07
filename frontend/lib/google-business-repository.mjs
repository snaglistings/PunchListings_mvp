// Server-side durable association repository; no Google requests or token storage.
// Only a qualified server-owned verifier may provide Google ownership evidence.
import {randomUUID,createHash} from 'node:crypto';
const deny=()=>{throw Error('GOOGLE_BUSINESS_ASSOCIATION_REJECTED');};
const valid=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,255}$/.test(v);
const same=(a,b)=>a!=null&&b!=null&&(a===b||(typeof a.equals==='function'&&a.equals(b)));
const key=id=>'google-business:'+createHash('sha256').update(id).digest('hex');
const collection='google_business_associations';
export function googleBusinessStorageApproved(env=process.env){
  return env.APP_ENV==='production'&&env.GOOGLE_BUSINESS_STORAGE_QUALIFIED==='true'&&env.GOOGLE_BUSINESS_OAUTH_LIVE_APPROVED==='true';
}
async function unique(D,name,q){
  const rows=await D.collection(name).find(q).limit(2).toArray();
  return rows.length===1?rows[0]:null;
}
async function authorize(D,actor,profileId,env){
  if(!googleBusinessStorageApproved(env)||actor?.role!=='pro'||!valid(actor.id)||!valid(profileId))deny();
  const indexes=await D.collection(collection).listIndexes().toArray();
  if(!indexes.some(i=>i.unique===true&&Object.keys(i.key).length===1&&i.key.profileId===1&&!i.sparse&&!i.partialFilterExpression&&!i.hidden))deny();
  const user=await unique(D,'users',{id:actor.id});
  const profile=await unique(D,'pro_profiles',{id:profileId});
  if(!user||user.role!=='pro'||(user.status!=null&&user.status!=='active')||user.email!==actor.email||
    !Number.isSafeInteger(user.tokenVersion??0)||(user.tokenVersion??0)<0||(user.tokenVersion??0)!==(actor.tokenVersion??0)||
    !profile||profile.userId!==user.id||user._id==null||profile._id==null)deny();
  return {user,profile};
}
async function current(D,profileId){
  const rows=await D.collection(collection).find({profileId}).limit(2).toArray();
  if(rows.length>1)deny();
  if(rows.length===1&&rows[0]._id!==key(profileId))deny();
  return rows[0]??null;
}
export async function persistGoogleBusinessAssociation(D,{actor,profileId,placeId,expectedRevision,publicDisplayApproved,verifyOwnership,env=process.env,now=Date.now}){
  if(!valid(placeId)||typeof publicDisplayApproved!=='boolean'||(expectedRevision!==null&&!valid(expectedRevision))||typeof verifyOwnership!=='function')deny();
  const bound=await authorize(D,actor,profileId,env),prior=await current(D,profileId);
  if((prior?.revision??null)!==expectedRevision)deny();
  if(prior&&(!same(prior.userRecordId,bound.user._id)||!same(prior.profileRecordId,bound.profile._id)||prior.userId!==bound.user.id))deny();
  // This dependency must be a real server-side GBP verifier, never an HTTP body.
  const grant=await verifyOwnership({userId:bound.user.id,profileId,placeId});
  if(grant?.source!=='google-business-profile-api'||grant.placeId!==placeId||grant.verified!==true||
    !['OWNER','PRIMARY_OWNER'].includes(grant.role)||typeof grant.locationName!=='string'||!/^locations\/[0-9]+$/.test(grant.locationName))deny();
  const latest=await authorize(D,actor,profileId,env);
  if(!same(latest.user._id,bound.user._id)||!same(latest.profile._id,bound.profile._id))deny();
  const t=now();if(!Number.isSafeInteger(t)||t<0)deny();
  const record={_id:key(profileId),source:'google-business-profile-oauth',status:'verified',profileId,userId:bound.user.id,userRecordId:bound.user._id,profileRecordId:bound.profile._id,ownerTokenVersion:bound.user.tokenVersion??0,placeId,locationName:grant.locationName,ownerAuthorizationConfirmed:true,publicDisplayApproved,verifiedAt:t,expiresAt:t+86400000,revokedAt:null,revision:randomUUID()};
  if(!prior)await D.collection(collection).insertOne(record);
  else{
    const { _id,...fields}=record;
    const r=await D.collection(collection).updateOne({_id,revision:expectedRevision,userRecordId:bound.user._id,profileRecordId:bound.profile._id},{$set:fields});
    if(r.matchedCount!==1)deny();
  }
  return record;
}
export async function revokeGoogleBusinessAssociation(D,{actor,profileId,env=process.env,now=Date.now}){
  const {user,profile}=await authorize(D,actor,profileId,env),prior=await current(D,profileId);
  if(!prior||prior.userId!==user.id||!same(prior.userRecordId,user._id)||!same(prior.profileRecordId,profile._id))deny();
  if(prior.status==='revoked')return true;
  const t=now();if(!Number.isSafeInteger(t)||t<0)deny();
  const r=await D.collection(collection).updateOne({_id:prior._id,revision:prior.revision,userRecordId:user._id,profileRecordId:profile._id},{$set:{status:'revoked',revokedAt:t,publicDisplayApproved:false,revision:randomUUID()}});
  if(r.matchedCount!==1)deny();
  return true;
}

export async function businessAssociationContext(D,actor,profileId,env=process.env){
  const {user,profile}=await authorize(D,actor,profileId,env),record=await current(D,profileId);
  if(record&&(!same(record.userRecordId,user._id)||!same(record.profileRecordId,profile._id)||record.userId!==user.id))deny();
  return {user,profile,record};
}
