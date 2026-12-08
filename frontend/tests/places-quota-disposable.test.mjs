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

import {fetchPlacesReviews} from '../lib/google-places-provider.mjs';

test('real disposable Mongo + injected HTTP: concurrent dispatch is bounded and failed attempts retain cost',{
  skip:process.env.PLACES_TEST_DISPOSABLE_MONGO!=='true'?'requires separately authorized dedicated disposable Mongo on loopback port 27097':false
},async()=>{
  assert.equal(process.env.PLACES_TEST_MONGO_URI,uri);
  for(const key of ['MONGO_URL','DB_NAME','JWT_SECRET','GOOGLE_OAUTH_CLIENT_SECRET','GOOGLE_BUSINESS_CLIENT_SECRET','GOOGLE_PLACES_API_KEY','GROQ_API_KEY','STRIPE_API_KEY','STRIPE_SECRET_KEY','RESEND_API_KEY','TWILIO_AUTH_TOKEN'])assert.ok(!process.env[key],key+' must be absent');
  const {MongoClient}=await import('mongodb');
  const client=new MongoClient(uri,{serverSelectionTimeoutMS:3000,connectTimeoutMS:3000});
  const D=client.db('places_transport_disposable_'+randomUUID().replaceAll('-',''));
  let owned=false;
  // Synthetic configuration is never installed in process.env.
  // Every call supplies a local fake HTTP transport, never global fetch.
  const live={...env,APP_ENV:'production',GOOGLE_PLACES_MODE:'live',GOOGLE_PLACES_ENABLED:'true',GOOGLE_PLACES_LIVE_APPROVED:'true',GOOGLE_PLACES_KEY_RESTRICTIONS_CONFIRMED:'true',GOOGLE_PLACES_API_KEY:'synthetic-not-a-secret'};
  let calls=0;
  const injected=async(url,options)=>{
    const number=++calls;
    assert.equal(url.origin,'https://maps.googleapis.com');
    assert.equal(url.pathname,'/maps/api/place/details/json');
    assert.equal(url.searchParams.get('fields'),'reviews');
    assert.equal(url.searchParams.get('place_id'),'fixture');
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    if(number===1)throw Error('synthetic uncertain transport failure');
    return {ok:true,json:async()=>({status:'OK',result:{reviews:[{author_name:'Synthetic fixture',rating:4,text:'Not a real review'}]}})};
  };
  const request=()=>fetchPlacesReviews('fixture',{D,env:live,fetchImpl:injected});
  try{
    await client.connect();
    assert.equal((await D.listCollections().toArray()).length,0);
    await D.createCollection(PLACES_USAGE_COLLECTION);
    owned=true;
    const col=D.collection(PLACES_USAGE_COLLECTION);
    for(const index of spec.indexes)await col.createIndex(index.key,index.options);
    await assert.rejects(request(),e=>e.code==='PLACES_USAGE_UNQUALIFIED');
    assert.equal(calls,0);assert.equal(await col.countDocuments({}),0);
    await D.command({collMod:PLACES_USAGE_COLLECTION,validator:spec.validator,validationLevel:'strict',validationAction:'error'});
    const start=new Date().toISOString().slice(0,10);
    const results=await Promise.allSettled(Array.from({length:30},request));
    assert.equal(new Date().toISOString().slice(0,10),start,'qualification crossed a UTC day boundary; rerun');
    assert.equal(calls,3);
    assert.equal(results.filter(x=>x.status==='fulfilled').length,2);
    assert.equal(results.filter(x=>x.status==='rejected'&&x.reason.code==='PLACES_UNAVAILABLE').length,1);
    assert.equal(results.filter(x=>x.status==='rejected'&&x.reason.code==='PLACES_QUOTA_EXHAUSTED').length,27);
    assert.deepEqual(await col.findOne({_id:'global:'+start},{projection:{_id:0,attempts:1,reservedMicroUsd:1}}),{attempts:3,reservedMicroUsd:300});
    await assert.rejects(request(),e=>e.code==='PLACES_QUOTA_EXHAUSTED');
    assert.equal(calls,3,'no retry or post-cap dispatch');
    assert.equal(await col.countDocuments({}),1);
    console.log('PASS actual Mongo + injected HTTP: 30 competitors, 3 dispatches, 27 quota refusals, 1 uncertain failure retained, 300 micro-USD reserved');
  }finally{
    try{if(owned)await D.dropDatabase();}finally{await client.close();}
  }
});
