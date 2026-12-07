import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {claimEmptyDemoDatabase,isDisposableDemoDatabase} from '../lib/seed-safety.mjs';
const env={DB_NAME:'policy_staging_test',MONGO_URL:'mongodb://127.0.0.1:42491/policy_staging_test',CONFIRM_ISOLATED_STAGING:'true',TWILIO_MODE:'mock',SMS_LIVE_APPROVED:'false'};
function fixture(initial={}){
 const records=new Map(Object.entries(initial)),writes=[];
 const D={databaseName:env.DB_NAME,listCollections:()=>({toArray:async()=>[...records.keys()].map(name=>({name}))}),collection:name=>({
  findOne:async()=>records.get(name)?.[0]??null,
  insertOne:async doc=>{if(records.get(name)?.some(row=>row._id===doc._id))throw Object.assign(Error('duplicate'),{code:11000});writes.push([name,doc]);records.set(name,[...(records.get(name)||[]),doc]);}
 })};
 return {D,records,writes};
}
test('demo bootstrap refuses nonisolated DB, mismatched DB name and enabled provider before writes',async()=>{
 for(const patch of [{CONFIRM_ISOLATED_STAGING:undefined},{MONGO_URL:'mongodb://remote/policy_staging_test'},{DB_NAME:'production'},{STRIPE_SECRET_KEY:'fixture'},{SMS_LIVE_APPROVED:'true'}]){
  const f=fixture();assert.equal(isDisposableDemoDatabase(f.D,{...env,...patch}),false);
  await assert.rejects(claimEmptyDemoDatabase(f.D,{...env,...patch}),/confirmed disposable/);assert.equal(f.writes.length,0);
 }
});
test('missing settings never permits demo seeding over existing accounts or accounting evidence',async()=>{
 for(const name of ['users','pro_profiles','credits_transactions','payment_transactions','coupons','payment_reversal_events','future_ledger']){
  const original={_id:'retain',paymentGrants:{test:20},reversalSettlements:{test:{journal:[{version:1}]}}};
  const f=fixture({[name]:[structuredClone(original)]});
  await assert.rejects(claimEmptyDemoDatabase(f.D,env),/contains records/);
  assert.deepEqual(f.records.get(name),[original]);assert.equal(f.writes.length,0);
 }
});
test('empty disposable bootstrap has exactly one durable claim and never reclaims interrupted initialization',async()=>{
 const f=fixture({users:[],credits_transactions:[]});
 const results=await Promise.allSettled([claimEmptyDemoDatabase(f.D,env),claimEmptyDemoDatabase(f.D,env)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(f.writes.length,1);await assert.rejects(claimEmptyDemoDatabase(f.D,env));assert.equal(f.writes.length,1);
});
test('actual demo initializer contains no destructive operations and publishes settings after records',async()=>{
 const source=await readFile(new URL('../lib/seed.js',import.meta.url),'utf8');
 assert.doesNotMatch(source,/\.(deleteMany|deleteOne|drop|dropDatabase|replaceOne)\s*\(/);
 assert.ok(source.indexOf('await claimEmptyDemoDatabase(db)')<source.indexOf("db.collection("));
 assert.ok(source.indexOf("db.collection('settings').insertOne(initialSettings)")>source.indexOf("db.collection('disputes').insertOne"));
});
test('HTTP seed endpoint denies unauthorized callers and refuses reset even for admin',async()=>{
 const context=vm.createContext({}),D={};let actor=null;
 const deps={'@/lib/api-helpers':{json:(body,status)=>({body,status})},'@/lib/mongodb':{getDb:async()=>D},'@/lib/jwt':{getUserFromRequest:async()=>actor}};
 const mod=new vm.SourceTextModule(await readFile(new URL('../app/api/seed/route.js',import.meta.url),'utf8'),{context});
 await mod.link(name=>new vm.SyntheticModule(Object.keys(deps[name]),function(){for(const [k,v] of Object.entries(deps[name]))this.setExport(k,v);},{context}));await mod.evaluate();
 assert.equal((await mod.namespace.POST({})).status,403);actor={role:'admin'};assert.equal((await mod.namespace.POST({})).status,409);
});
