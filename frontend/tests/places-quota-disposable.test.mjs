import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {STAGING_COLLECTION_SPECS} from '../lib/staging-schema.mjs';
import {reservePlacesAttempt,PLACES_USAGE_COLLECTION,PLACES_USAGE_INDEX} from '../lib/google-places-usage.mjs';
const spec=STAGING_COLLECTION_SPECS[PLACES_USAGE_COLLECTION];
const uri='mongodb://127.0.0.1:27097';
const env={GOOGLE_PLACES_BUDGET_BOUND_APPROVED:'true',GOOGLE_PLACES_MAX_ATTEMPTS_DAILY:'9',GOOGLE_PLACES_MAX_ATTEMPT_COST_MICROUSD:'100',GOOGLE_PLACES_DAILY_BUDGET_MICROUSD:'350'};
const now=new Date('2026-12-07T12:00:00Z');
test('controlled manifest declares strict quota schema and non-expiring review index',()=>{
  assert.deepEqual(spec.validator.$jsonSchema.required,['_id','day','attempts','reservedMicroUsd','createdAt']);
  assert.equal(spec.validator.$jsonSchema.additionalProperties,false);
  assert.deepEqual(spec.validator.$jsonSchema.properties.attempts.bsonType,['int','long']);
  assert.deepEqual(spec.indexes,[{key:{day:1},options:{name:PLACES_USAGE_INDEX}}]);
});
test('disposable Mongo schema, concurrent request/cost caps and failed reservation retention',{
  skip:process.env.PLACES_TEST_DISPOSABLE_MONGO!=='true'?'requires separately authorized dedicated disposable Mongo on loopback port 27097':false
},async()=>{
  assert.equal(process.env.PLACES_TEST_MONGO_URI,uri);
  for(const key of ['MONGO_URL','DB_NAME','GOOGLE_PLACES_API_KEY','GROQ_API_KEY','STRIPE_API_KEY','RESEND_API_KEY','TWILIO_AUTH_TOKEN'])assert.ok(!process.env[key],key+' must be absent');
  const {MongoClient}=await import('mongodb');
  const client=new MongoClient(uri,{serverSelectionTimeoutMS:3000,connectTimeoutMS:3000});
  const name='places_quota_disposable_'+randomUUID().replaceAll('-','');
  const D=client.db(name);
  let owned=false;
  try{
    await client.connect();
    assert.equal((await D.listCollections().toArray()).length,0);
    await D.createCollection(PLACES_USAGE_COLLECTION,{validator:spec.validator,validationLevel:'strict',validationAction:'error'});
    owned=true;
    const c=D.collection(PLACES_USAGE_COLLECTION);
    for(const index of spec.indexes)await c.createIndex(index.key,index.options);
    const results=await Promise.all(Array.from({length:30},()=>reservePlacesAttempt(D,env,now)));
    assert.equal(results.filter(Boolean).length,3);
    const row=await c.findOne({_id:'global:2026-12-07'});
    assert.equal(row.attempts,3);assert.equal(row.reservedMicroUsd,300);
    assert.equal(await reservePlacesAttempt(D,env,now),false);
    const countBound={...env,GOOGLE_PLACES_MAX_ATTEMPTS_DAILY:'2',GOOGLE_PLACES_DAILY_BUDGET_MICROUSD:'10000'};
    const next=new Date('2026-12-08T12:00:00Z');
    const counted=await Promise.all(Array.from({length:25},()=>reservePlacesAttempt(D,countBound,next)));
    assert.equal(counted.filter(Boolean).length,2);
    assert.equal((await c.findOne({_id:'global:2026-12-08'})).reservedMicroUsd,200);
    await assert.rejects(c.insertOne({_id:'global:2026-12-09',day:'2026-12-09',attempts:-1,reservedMicroUsd:0,createdAt:now}));
    await assert.rejects(c.insertOne({_id:'global:2026-12-09',day:'2026-12-09',attempts:0,reservedMicroUsd:1.5,createdAt:now}));
  }finally{
    try{if(owned)await D.dropDatabase();}finally{await client.close();}
  }
});
