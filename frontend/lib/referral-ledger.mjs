// Standalone Mongo compatible: durable claim + atomic per-profile credit markers.
import {createHash} from 'node:crypto';
const key=id=>createHash('sha256').update(id).digest('hex');
const validId=v=>typeof v==='string'&&v.length>0&&v.length<=128;
export class ReferralError extends Error{constructor(message,status){super(message);this.status=status;}}
export async function redeemReferral(D,actor,profileId,rawCode){
 if(actor?.role!=='pro'||!validId(profileId))throw new ReferralError('not found',404);
 const profiles=D.collection('pro_profiles'),claims=D.collection('referral_redemptions');
 const pro=await profiles.findOne({id:profileId,userId:actor.id});
 if(!pro)throw new ReferralError('not found',404);
 const code=typeof rawCode==='string'?rawCode.trim().toUpperCase():'';
 if(!/^PRO-[A-Z0-9]{5,32}$/.test(code))throw new ReferralError('invalid referral code',400);
 const id=key(profileId);
 let claim=await claims.findOne({_id:id});
 if(!claim){
  if(pro.referredBy)throw new ReferralError('referral already applied',409);
  // Legacy partial grants are not safe to replay automatically.
  if(await D.collection('credits_transactions').findOne({type:'referral_bonus',$or:[{proId:profileId,'meta.referrerProId':{$exists:true}},{'meta.referredProId':profileId}]}))throw new ReferralError('legacy referral requires reconciliation',409);
  const matches=await profiles.find({referralCode:code}).limit(2).toArray();
  if(matches.length!==1||matches[0].id===profileId||matches[0].userId===actor.id)throw new ReferralError('invalid referral code',400);
  const ref=matches[0],settings=await D.collection('settings').findOne({id:'global'});
  const bonus=(v,d)=>Number.isSafeInteger(v)&&v>=0&&v<=10000?v:d;
  const proposed={_id:id,profileId,userId:actor.id,code,referrerId:ref.id,referrerUserId:ref.userId,referrerBonus:bonus(settings?.referrerBonus,10),refereeBonus:bonus(settings?.refereeBonus,20),state:'pending',createdAt:new Date()};
  try{await claims.insertOne(proposed);}catch(e){if(e.code!==11000)throw e;}
  claim=await claims.findOne({_id:id});
 }
 if(!claim||claim.code!==code||claim.userId!==actor.id)throw new ReferralError('referral already claimed',409);
 if(claim.state==='completed')return {ok:true,referrerBonus:claim.referrerBonus,refereeBonus:claim.refereeBonus,replayed:true};
 const marker='referralGrants.'+id;
 // Reserve the recipient identity before issuing either grant; conditional updates
 // make retries safe after an acknowledged or ambiguous write.
 const grant=async(profile,user,amount,extra={},condition={})=>{
  const filter={id:profile,userId:user,[marker]:{$exists:false},...condition};
  await profiles.updateOne(filter,{$inc:{credits:amount},$set:{[marker]:amount,...extra}});
  const row=await profiles.findOne({id:profile,userId:user});
  if(row?.referralGrants?.[id]!==amount)throw new ReferralError('referral pending reconciliation',503);
 };
 await grant(profileId,actor.id,claim.refereeBonus,{referredBy:claim.referrerId,referredAt:claim.createdAt},{$or:[{referredBy:{$exists:false}},{referredBy:null}]});
 await grant(claim.referrerId,claim.referrerUserId,claim.referrerBonus);
 for(const [suffix,proId,amount,meta] of [['referrer',claim.referrerId,claim.referrerBonus,{referredProId:profileId}],['referee',profileId,claim.refereeBonus,{referrerProId:claim.referrerId}]]){
  const txId='referral:'+id+':'+suffix;
  await D.collection('credits_transactions').updateOne({_id:txId},{$setOnInsert:{id:txId,proId,amount,type:'referral_bonus',cost:0,status:'paid',meta,createdAt:claim.createdAt}},{upsert:true});
 }
 await claims.updateOne({_id:id},{$set:{state:'completed',completedAt:new Date()}});
 return {ok:true,referrerBonus:claim.referrerBonus,refereeBonus:claim.refereeBonus};
}
