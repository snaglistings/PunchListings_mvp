import assert from 'node:assert/strict';
import {MongoClient,BSON} from 'mongodb';
import {databaseConfig,verifyReadiness,connectionPool} from '../lib/database-config.mjs';
import {claimEmptyDemoDatabase} from '../lib/seed-safety.mjs';
const c=databaseConfig();
assert.equal(c.mode,'isolated');
const client=new MongoClient(c.uri,{serverSelectionTimeoutMS:5000});
await client.connect();
const D=client.db(c.name),R=client.db(c.name+'_restore');
const pool=connectionPool(uri=>new MongoClient(uri,{serverSelectionTimeoutMS:5000}));
try{
 assert.equal((await D.listCollections().toArray()).length,0);
 assert.equal((await R.listCollections().toArray()).length,0);
 await assert.rejects(verifyReadiness(D,c),/provisioning/);
 await D.collection('settings').insertOne({_id:'config',id:'global',leadCost:6});
 await D.collection('users').insertOne({_id:'user',id:'user',email:'fixture@example.invalid',acceptedTos:{version:'fixture',at:new Date('2026-01-01')}});
 await D.collection('pro_profiles').insertOne({_id:'pro',id:'pro',credits:20,paymentGrants:{fixture:20},refundGrants:{fixture:2}});
 await D.collection('credits_transactions').insertOne({_id:'payment',stripeSessionId:'cs_test_fixture',proId:'pro',amount:20});
 await D.collection('services').insertOne({_id:'trade',id:'trade',creditCost:6});
 await D.collection('skills').insertOne({_id:'skill',serviceId:'trade'});
 await D.collection('policy_versions').insertOne({_id:'fixture',content:'Synthetic policy'});
 await assert.rejects(verifyReadiness(D,c),/index/);
 await D.collection('users').createIndex({email:1},{unique:true});
 await D.collection('credits_transactions').createIndex({stripeSessionId:1},{unique:true,partialFilterExpression:{stripeSessionId:{$type:'string'}},name:'uniq_stripeSessionId'});
 await verifyReadiness(D,c);
 const dbs=await Promise.all(Array.from({length:12},()=>pool.get(c)));assert.ok(dbs.every(db=>db===dbs[0]));
 const attempts=await Promise.allSettled(Array.from({length:8},(_,i)=>D.collection('credits_transactions').insertOne({_id:'attempt-'+i,stripeSessionId:'cs_test_concurrent',amount:5})));
 assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
 assert.ok(attempts.filter(x=>x.status==='rejected').every(x=>x.reason.code===11000));
 await assert.rejects(claimEmptyDemoDatabase(D),/contains records/);
 const snapshot={};
 for(const {name} of await D.listCollections().toArray()){
  const docs=await D.collection(name).find({}).sort({_id:1}).toArray();
  const indexes=await D.collection(name).listIndexes().toArray();
  snapshot[name]={docs,indexes};
  await R.createCollection(name);
  if(docs.length)await R.collection(name).insertMany(docs.map(d=>BSON.deserialize(BSON.serialize(d))));
  for(const index of indexes.filter(i=>i.name!=='_id_')){const {v,ns,key,...opts}=index;await R.collection(name).createIndex(key,opts);}
 }
 for(const [name,{docs,indexes}] of Object.entries(snapshot)){
  assert.deepEqual(await R.collection(name).find({}).sort({_id:1}).toArray(),docs);
  assert.deepEqual(await R.collection(name).listIndexes().toArray(),indexes);
 }
 assert.equal((await R.collection('pro_profiles').findOne({_id:'pro'})).credits,20);
 assert.deepEqual(await D.collection('pro_profiles').findOne({_id:'pro'}),snapshot.pro_profiles.docs[0]);
 console.log('PASS real Mongo readiness, single-flight, concurrent unique settlement marker, seed rejection, BSON fixture and index restoration');
}finally{await pool.close();await client.close()}
