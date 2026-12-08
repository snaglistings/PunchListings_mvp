import {STAGING_COLLECTION_SPECS} from '../lib/staging-schema.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {placesBudget,reservePlacesAttempt} from '../lib/google-places-usage.mjs';
import {reconcileProviderDay} from '../lib/provider-billing-reconciliation.mjs';
const env={GOOGLE_PLACES_BUDGET_BOUND_APPROVED:'true',GOOGLE_PLACES_MAX_ATTEMPTS_DAILY:'3',GOOGLE_PLACES_MAX_ATTEMPT_COST_MICROUSD:'100',GOOGLE_PLACES_DAILY_BUDGET_MICROUSD:'250'};
const now=new Date('2026-12-07T12:00:00Z');
const qualifiedCollections=()=>({toArray:async()=>[{name:'google_places_usage',type:'collection',options:{validator:structuredClone(STAGING_COLLECTION_SPECS.google_places_usage.validator),validationLevel:'strict',validationAction:'error'}}]});

test('Places budget requires approved positive bounded integer amounts',()=>{
  assert.deepEqual(placesBudget(env),{attempts:3,unit:100,daily:250});
  for(const patch of [{GOOGLE_PLACES_BUDGET_BOUND_APPROVED:'false'},{GOOGLE_PLACES_MAX_ATTEMPTS_DAILY:'0'},{GOOGLE_PLACES_MAX_ATTEMPT_COST_MICROUSD:'251'},{GOOGLE_PLACES_DAILY_BUDGET_MICROUSD:'2.5'}])
    assert.throws(()=>placesBudget({...env,...patch}),/PLACES_BUDGET_UNQUALIFIED/);
});
test('missing or expiring ledger fails before any write',async()=>{
  for(const indexes of [[],[{name:'places_usage_day_review',key:{day:1}},{name:'ttl',expireAfterSeconds:0}]]){
    const D={listCollections:qualifiedCollections,collection:()=>({listIndexes:()=>({toArray:async()=>indexes}),updateOne:()=>assert.fail('unexpected write')})};
    await assert.rejects(reservePlacesAttempt(D,env,now),/PLACES_USAGE_UNQUALIFIED/);
  }
});
test('one conditional update reserves both attempt and cost without refunds',async()=>{
  const calls=[];
  const D={listCollections:qualifiedCollections,collection:name=>{assert.equal(name,'google_places_usage');return {
    listIndexes:()=>({toArray:async()=>[{name:'places_usage_day_review',key:{day:1}}]}),
    updateOne:async(...args)=>{calls.push(args);return {modifiedCount:1};}
  };}};
  assert.equal(await reservePlacesAttempt(D,env,now),true);
  assert.equal(calls.length,2);
  assert.deepEqual(calls[0][0],{_id:'global:2026-12-07'});
  assert.deepEqual(calls[1],[{_id:'global:2026-12-07',day:'2026-12-07',attempts:{$type:['int','long'],$gte:0,$lt:3},reservedMicroUsd:{$type:['int','long'],$gte:0,$lte:150}},{$inc:{attempts:1,reservedMicroUsd:100}}]);
});
test('quota exhaustion refuses dispatch and no reservation is released',async()=>{
  const D={listCollections:qualifiedCollections,collection:()=>({listIndexes:()=>({toArray:async()=>[{name:'places_usage_day_review',key:{day:1}}]}),updateOne:async()=>({modifiedCount:0})})};
  assert.equal(await reservePlacesAttempt(D,env,now),false);
});
const ledger={provider:'groq',day:'2026-12-07',scope:'dedicated-test',attempts:2,reservedMicroUsd:200};
const statement={provider:'groq',day:ledger.day,scope:ledger.scope,currency:'USD',billableRequests:2,billedMicroUsd:150,evidenceId:'fixture-statement',final:true};
test('same-scope final statement reconciles without automatic adjustments',()=>{
  const out=reconcileProviderDay(ledger,statement);
  assert.equal(out.status,'WITHIN_RESERVATION');assert.equal(out.costVariance,-50);assert.equal(out.automaticAdjustment,false);
});
test('overages, ambiguous attempts and provisional statements require review',()=>{
  assert.deepEqual(reconcileProviderDay(ledger,{...statement,billedMicroUsd:201,billableRequests:3}).flags,['BILLED_ABOVE_RESERVATION','BILLED_REQUESTS_ABOVE_ATTEMPTS']);
  assert.deepEqual(reconcileProviderDay(ledger,{...statement,billableRequests:1,final:false}).flags,['UNACCOUNTED_OR_UNBILLED_ATTEMPTS','STATEMENT_NOT_FINAL']);
});
test('wrong period, currency, scope, provider or malformed numbers rejected',()=>{
  for(const patch of [{day:'2026-12-08'},{scope:'other'},{provider:'google_places'},{currency:'EUR'},{billedMicroUsd:1.5},{evidenceId:''}])
    assert.throws(()=>reconcileProviderDay(ledger,{...statement,...patch}),/RECONCILIATION_INPUT_INVALID/);
});

test('index-only, lax, warning and altered validators fail before any ledger write',async()=>{
  const valid=STAGING_COLLECTION_SPECS.google_places_usage.validator;
  for(const metadata of [
    [],[{type:'view',options:{validator:valid}}],
    [{type:'collection',options:{}}],
    [{type:'collection',options:{validator:valid,validationLevel:'moderate'}}],
    [{type:'collection',options:{validator:valid,validationAction:'warn'}}],
    [{type:'collection',options:{validator:{$jsonSchema:{bsonType:'object'}}}}]
  ]){
    const D={listCollections:()=>({toArray:async()=>metadata}),collection:()=>assert.fail('collection must not be accessed')};
    await assert.rejects(reservePlacesAttempt(D,env,now),/PLACES_USAGE_UNQUALIFIED/);
  }
});
test('partial, sparse and hidden indexes cannot qualify budget storage',async()=>{
  for(const patch of [{partialFilterExpression:{day:{$exists:true}}},{sparse:true},{hidden:true}]){
    const D={listCollections:qualifiedCollections,collection:()=>({listIndexes:()=>({toArray:async()=>[{name:'places_usage_day_review',key:{day:1},...patch}]}),updateOne:()=>assert.fail('unexpected write')})};
    await assert.rejects(reservePlacesAttempt(D,env,now),/PLACES_USAGE_UNQUALIFIED/);
  }
});
