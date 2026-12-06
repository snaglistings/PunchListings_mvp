import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {databaseConfig,verifyIdentity,connectionPool} from '../lib/database-config.mjs';
import {buildEnvironment} from '../lib/build-safety.mjs';
import {claimEmptyDemoDatabase} from '../lib/seed-safety.mjs';
const cases=JSON.parse(readFileSync(new URL('./database-config-cases.json',import.meta.url),'utf8'));
for(const x of cases)test(x.label,()=>x.valid?assert.ok(databaseConfig(x.env)):assert.throws(()=>databaseConfig(x.env)));
test('identity is required before managed use',async()=>{
 const c=databaseConfig(cases[0].env);
 const D={databaseName:c.name,collection:()=>({findOne:async()=>({environment:'production',database:c.name,instance:c.instance})})};
 await assert.rejects(verifyIdentity(D,c),/identity/);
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
