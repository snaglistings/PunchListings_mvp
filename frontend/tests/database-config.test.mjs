import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {databaseConfig,verifyIdentity,verifyReadiness,connectionPool,expectedManifestHash,expectedProductionManifestHash,runtimeDatabaseConfig,PRODUCTION_READINESS_CLAIM_ID,PRODUCTION_READINESS_VERSION} from '../lib/database-config.mjs';
import {buildEnvironment} from '../lib/build-safety.mjs';
import {claimEmptyDemoDatabase} from '../lib/seed-safety.mjs';
import {STAGING_PROVISIONING_ID,STAGING_READINESS_CLAIM_ID,STAGING_READINESS_VERSION} from '../lib/staging-schema.mjs';
const cases=JSON.parse(readFileSync(new URL('./database-config-cases.json',import.meta.url),'utf8'));
for(const x of cases)test(x.label,()=>x.valid?assert.ok(databaseConfig(x.env)):assert.throws(()=>databaseConfig(x.env)));
test('identity is required before managed use',async()=>{
 const c=databaseConfig(cases[0].env);
 const D={databaseName:c.name,collection:()=>({findOne:async()=>({environment:'production',database:c.name,instance:c.instance})})};
 await assert.rejects(verifyIdentity(D,c),/identity/);
});
function stagingReadinessDb(c,{legacy=false,settingsFixture=true,wrongManifest=false,wrongIdentity=false,missingUsersIndex=false,missingCreditsIndex=false}={}){
 const claim={
  state:'completed',instance:c.instance,planVersion:1,readinessVersion:legacy?1:STAGING_READINESS_VERSION,
  fixtureSet:STAGING_PROVISIONING_ID,manifestHash:wrongManifest?'a'.repeat(64):expectedManifestHash(c),
 };
 const marker={environment:wrongIdentity?'production':'staging',database:c.name,instance:c.instance};
 return {
  databaseName:c.name,
  command:async()=>({ok:1}),
  collection:name=>({
   findOne:async query=>name==='infrastructure_checks'?(query._id==='environment'?marker:
    query._id===STAGING_READINESS_CLAIM_ID?claim:null):null,
   find:()=>({limit:()=>({toArray:async()=>settingsFixture?[{_id:'settings-global',id:'global',synthetic:true,provisioningId:STAGING_PROVISIONING_ID}]:[]})}),
    listIndexes:()=>({
     toArray:async()=>name==='users'
      ? (missingUsersIndex?[]:[{unique:true,key:{email:1}}])
      : (missingCreditsIndex?[]:[{unique:true,key:{stripeSessionId:1},partialFilterExpression:{stripeSessionId:{$type:'string'}}}]),
    }),
  }),
 };
}
test('staging readiness requires matching completed claim and synthetic settings',async()=>{
 const c=databaseConfig(cases[0].env);
 await verifyReadiness(stagingReadinessDb(c),c);
 await assert.rejects(verifyReadiness(stagingReadinessDb(c,{legacy:true}),c),/provisioning required/);
 await assert.rejects(verifyReadiness(stagingReadinessDb(c,{wrongManifest:true}),c),/provisioning required/);
 await assert.rejects(verifyReadiness(stagingReadinessDb(c,{settingsFixture:false}),c),/provisioning required/);
});
test('staging readiness rejects invalid identity claims and missing unique indexes',async()=>{
 const c=databaseConfig(cases[0].env);
 await assert.rejects(verifyReadiness(stagingReadinessDb(c,{wrongIdentity:true}),c),/identity/);
 await assert.rejects(verifyReadiness(stagingReadinessDb(c,{missingUsersIndex:true}),c),/index/);
 await assert.rejects(verifyReadiness(stagingReadinessDb(c,{missingCreditsIndex:true}),c),/index/);
});
test('initial connection is single-flight; failed connection discarded and retried',async()=>{
 let calls=0,closed=0;
 const c=databaseConfig(cases[1].env);
 const D={databaseName:c.name,command:async()=>({ok:1}),collection:name=>({find:()=>({limit:()=>({toArray:async()=>[{_id:'settings'}]})}),listIndexes:()=>({toArray:async()=>name==='users'?[{unique:true,key:{email:1}}]:[{unique:true,key:{stripeSessionId:1},partialFilterExpression:{stripeSessionId:{$type:'string'}}}]})})};
 const p=connectionPool(()=>{const n=++calls;return {connect:async()=>{if(n===1)throw Error('fixture outage')},close:async()=>{closed++},db:()=>D}});
 await assert.rejects(p.get(c));assert.equal(closed,1);
 const clients=await Promise.all(Array.from({length:20},()=>p.get(c)));
 assert.equal(calls,2);assert.ok(clients.every(x=>x===D));
 await assert.rejects(p.get({...c,name:'punchlistings_dev'}),/changed/);
 await p.close();
});
test('build child cannot inherit actual database URI',()=>{
 const e=buildEnvironment({MONGO_URL:'secret',DB_NAME:'punchlistings_prod'});assert.notEqual(e.MONGO_URL,'secret');assert.throws(()=>databaseConfig(e));
});
test('seed rejects managed database before any access',async()=>{
 await assert.rejects(claimEmptyDemoDatabase({databaseName:'punchlistings_staging',listCollections(){throw Error('unexpected access')}},cases[0].env),/disposable/);
});

test('managed runtime requires exact release digest, not a syntactically valid substitute',()=>{const env=cases[0].env,c=databaseConfig(env),hash=expectedManifestHash(c);assert.throws(()=>runtimeDatabaseConfig(env),/manifest hash/);assert.throws(()=>runtimeDatabaseConfig({...env,DB_EXPECTED_MANIFEST_HASH:'0'.repeat(64)}),/manifest hash/);assert.equal(runtimeDatabaseConfig({...env,DB_EXPECTED_MANIFEST_HASH:hash}).expectedManifestHash,hash);});
test('production runtime requires exact manifest and completed non-synthetic readiness claim',async()=>{
 const env={
  APP_ENV:'production',NODE_ENV:'production',DB_NAME:'punchlistings_prod',
  DB_EXPECTED_HOST:'pl-prod-01.example.mongodb.net',DB_INSTANCE_ID:'pl-prod-01-v1',
  MONGO_URL:'mongodb+srv://pl_prod_app:fixture@pl-prod-01.example.mongodb.net/punchlistings_prod?retryWrites=true&w=majority&tls=true',
 };
 const base=databaseConfig(env),hash=expectedProductionManifestHash(base);
 assert.throws(()=>runtimeDatabaseConfig(env),/manifest hash/);
 assert.throws(()=>runtimeDatabaseConfig({...env,DB_EXPECTED_MANIFEST_HASH:'0'.repeat(64)}),/manifest hash/);
 const c=runtimeDatabaseConfig({...env,DB_EXPECTED_MANIFEST_HASH:hash});
 const makeDb=({wrongClaim=false,synthetic=false}={})=>({
  databaseName:c.name,
  command:async()=>({ok:1}),
  collection:name=>({
   findOne:async query=>name!=='infrastructure_checks'?null:query._id==='environment'
    ?{environment:'production',database:c.name,instance:c.instance}
    :query._id===PRODUCTION_READINESS_CLAIM_ID
     ?{state:'completed',instance:c.instance,planVersion:1,readinessVersion:PRODUCTION_READINESS_VERSION,manifestHash:wrongClaim?'0'.repeat(64):hash}
     :null,
   find:()=>({limit:()=>({toArray:async()=>[{id:'global',synthetic,environment:'production',provisioningVersion:PRODUCTION_READINESS_VERSION}]})}),
   listIndexes:()=>({toArray:async()=>name==='users'
    ?[{unique:true,key:{email:1}}]
    :[{unique:true,key:{stripeSessionId:1},partialFilterExpression:{stripeSessionId:{$type:'string'}}}]}),
  }),
 });
 await verifyReadiness(makeDb(),c);
 await assert.rejects(verifyReadiness(makeDb({wrongClaim:true}),c),/provisioning required/);
 await assert.rejects(verifyReadiness(makeDb({synthetic:true}),c),/settings required/);
});
test('candidate staging manifest identity is independently reproducible',()=>{
 const c={mode:'staging',name:'punchlistings_staging',host:'pl-staging-01.ygcv3mk.mongodb.net',instance:'pl-staging-01-v1'};
  assert.equal(expectedManifestHash(c),'e1cc95145e83d61ff2b308cdc887a7afd73e0821f49632b5b8e3a98736db2ed9');
});
test('frontend staging config refuses each configured live provider credential',()=>{
 const base=cases[0].env;
 for(const key of ['RESEND_API_KEY','STRIPE_API_KEY','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET',
  'TWILIO_AUTH_TOKEN','TWILIO_ACCOUNT_SID','OPENAI_API_KEY','GOOGLE_AI_API_KEY',
  'GOOGLE_PLACES_API_KEY','GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET',
   'GOOGLE_BUSINESS_CLIENT_ID','GOOGLE_BUSINESS_CLIENT_SECRET','GOOGLE_BUSINESS_TOKEN_ENCRYPTION_KEY',
  'EMERGENT_LLM_KEY','LANDING_MEDIA_BUCKET_ID','NEXT_PUBLIC_STRIPE_PK','VAPID_PRIVATE_KEY']){
  assert.throws(()=>databaseConfig({...base,[key]:'fixture-only'}),undefined,key);
 }
 assert.throws(()=>databaseConfig({...base,GROQ_API_KEY:'fixture-only',GROQ_ENABLED:'true'}),undefined,'Groq not explicitly disabled');
 assert.throws(()=>databaseConfig({...base,'PunchListings-Staging-Groq':'',GROQ_API_KEY:'fixture-only'}),undefined,'dedicated staging key missing');
});
test('frontend staging accepts the Replit underscore spelling for its dedicated Groq secret',()=>{
 const env={...cases[0].env,'PunchListings_Staging_Groq':cases[0].env['PunchListings-Staging-Groq']};
 delete env['PunchListings-Staging-Groq'];
 assert.equal(databaseConfig(env).mode,'staging');
});
