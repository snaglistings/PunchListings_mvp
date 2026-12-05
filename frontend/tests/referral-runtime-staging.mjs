import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MongoClient} from 'mongodb';
import {isolatedTarget} from './isolated-target.mjs';
import {redeemReferral} from '../lib/referral-ledger.mjs';
const {uri,dbName}=isolatedTarget(),client=new MongoClient(uri);
try{
 await client.connect();const D=client.db(dbName),profiles=D.collection('pro_profiles');
 const id=randomUUID(),ref=randomUUID(),user=randomUUID(),refUser=randomUUID(),code='PRO-'+ref.replaceAll('-','').toUpperCase();
 await profiles.insertMany([{id,userId:user,credits:20},{id:ref,userId:refUser,credits:20,referralCode:code}]);
 const wrapped={collection(name){
  const c=D.collection(name);
  return new Proxy(c,{get(target,prop){
   const v=target[prop];if(typeof v!=='function')return v;
   if(name==='referral_redemptions'&&prop==='insertOne')return async(...args)=>{await v.apply(target,args);throw Error('simulated interrupted request');};
   return v.bind(target);
  }});
 }};
 await assert.rejects(redeemReferral(wrapped,{id:user,role:'pro'},id,code));
 // Never invoke reconciliation from this test: the actual Next runtime must do it.
 const deadline=Date.now()+150000;
 let done=false;
 while(Date.now()<deadline){
  const claim=await D.collection('referral_redemptions').findOne({profileId:id});
  if(claim?.state==='completed'){done=true;break;}
  await new Promise(r=>setTimeout(r,1000));
 }
 assert.ok(done,'actual application recovery worker did not complete claim');
 assert.equal((await profiles.findOne({id})).credits,40);
 assert.equal((await profiles.findOne({id:ref})).credits,30);
 assert.equal(await D.collection('credits_transactions').countDocuments({proId:{$in:[id,ref]}}),2);
 assert.equal(await D.collection('notifications').countDocuments({userId:refUser}),1);
 console.log('PASS: actual Next.js runtime automatically reconciled interrupted referral');
}finally{await client.close();}
