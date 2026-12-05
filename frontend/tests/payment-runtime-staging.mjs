import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MongoClient} from 'mongodb';
import {isolatedTarget} from './isolated-target.mjs';
const {uri,dbName}=isolatedTarget(),client=new MongoClient(uri);
try{
 await client.connect();const D=client.db(dbName),id=randomUUID(),proId='p'+id,userId='u'+id;
 await D.collection('pro_profiles').insertOne({id:proId,userId,credits:20});
 // Synthetic verified pending record ONLY in the isolated DB. No provider call or live payment.
 await D.collection('payment_transactions').insertOne({id,sessionId:'cs_test_'+id,proId,userId,packageId:'starter',credits:10,amount:12,amountCents:1200,currency:'usd',liveMode:false,fulfillmentVersion:1,paymentStatus:'paid',fulfillmentState:'pending',verifiedAt:new Date()});
 const deadline=Date.now()+150000;let done=false;
 while(Date.now()<deadline){
  if((await D.collection('payment_transactions').findOne({id})).fulfillmentState==='completed'){done=true;break;}
  await new Promise(r=>setTimeout(r,1000));
 }
 assert.ok(done,'actual backend scheduler failed to reconcile pending payment');
 assert.equal((await D.collection('pro_profiles').findOne({id:proId})).credits,30);
 assert.equal(await D.collection('credits_transactions').countDocuments({proId,type:'purchase'}),1);
 assert.equal(await D.collection('notifications').countDocuments({userId}),1);
 console.log('PASS: actual FastAPI scheduler reconciled synthetic verified pending payment');
}finally{await client.close();}
