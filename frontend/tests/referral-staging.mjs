import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MongoClient} from 'mongodb';
import {isolatedTarget} from './isolated-target.mjs';
import {redeemReferral,reconcilePendingReferrals} from '../lib/referral-ledger.mjs';
const {uri,dbName}=isolatedTarget();
const client=new MongoClient(uri);
try{
 await client.connect();
 // Separate database prevents background runtime worker from racing fault injection.
 const D=client.db(dbName+'_referral_test');
 const profiles=D.collection('pro_profiles');
 const make=async()=>{
  const id=randomUUID(),ref=randomUUID(),user=randomUUID(),refUser=randomUUID();
  const code='PRO-'+ref.replaceAll('-','').toUpperCase();
  await profiles.insertMany([{id,userId:user,credits:20},{id:ref,userId:refUser,credits:20,referralCode:code}]);
  return {id,ref,user,refUser,code,actor:{id:user,role:'pro'}};
 };
 const redeem=(x,db=D)=>redeemReferral(db,x.actor,x.id,x.code);
 const verify=async x=>{
  assert.equal((await profiles.findOne({id:x.id})).credits,40);
  assert.equal((await profiles.findOne({id:x.ref})).credits,30);
  assert.equal(await D.collection('credits_transactions').countDocuments({proId:{$in:[x.id,x.ref]}}),2);
  assert.equal(await D.collection('notifications').countDocuments({userId:x.refUser}),1);
  assert.equal((await D.collection('referral_redemptions').findOne({profileId:x.id})).state,'completed');
 };
 const x=await make();
 const outcomes=await Promise.allSettled(Array.from({length:12},()=>redeem(x)));
 assert.ok(outcomes.some(r=>r.status==='fulfilled'));
 await redeem(x);await verify(x);
 await assert.rejects(redeemReferral(D,{id:'foreign',role:'pro'},x.id,x.code),e=>e.status===404);
 // Inject a lost acknowledgement AFTER each persistent mutation.
 for(const stage of [1,2,3,4,5,6,7]){
  const y=await make();let writes=0;
  const wrapped={collection(name){
   const c=D.collection(name);
   return new Proxy(c,{get(target,prop){
    const v=target[prop];if(typeof v!=='function')return v;
    if(!['insertOne','updateOne'].includes(prop))return v.bind(target);
    return async(...args)=>{const result=await v.apply(target,args);if(++writes===stage)throw Error('simulated lost acknowledgement');return result;};
   }});
  }};
  await assert.rejects(redeem(y,wrapped));
  await reconcilePendingReferrals(D);
  await redeem(y);await verify(y);
 }
 const z=await make(),ref=await profiles.findOne({id:z.ref});
 const LostClaim={collection(name){const c=D.collection(name);return new Proxy(c,{get(target,k){const v=target[k];if(typeof v!=='function')return v;if(name==='referral_redemptions'&&k==='insertOne')return async(...a)=>{await v.apply(target,a);throw Error('lost claim acknowledgement');};return v.bind(target);}});}};
 await assert.rejects(redeem(z,LostClaim));
 await profiles.deleteOne({_id:ref._id});
 const replacement=await profiles.insertOne({id:ref.id,userId:ref.userId,credits:70,referralCode:z.code});
 await reconcilePendingReferrals(D);
 assert.equal((await profiles.findOne({_id:replacement.insertedId})).credits,70);
 assert.equal((await profiles.findOne({id:z.id})).credits,20);
 assert.equal((await D.collection('referral_redemptions').findOne({profileId:z.id})).state,'pending');
 assert.equal(await D.collection('credits_transactions').countDocuments({proId:{$in:[z.id,z.ref]}}),0);
 console.log('PASS: referral replacement recipient fails closed with claim retained');
 console.log('PASS: real Mongo referral concurrency, seven interrupted write stages, reconciliation and duplicate-resistant notifications');
 await D.dropDatabase();
}finally{await client.close();}
