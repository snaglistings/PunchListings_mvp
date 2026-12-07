import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../app/api/admin/ai-usage/route.js',import.meta.url),'utf8');
async function fixture(actor,env={}){
 let reads=0;
 const D={collection(name){
  assert.equal(name,'ai_classification_usage');
  return {
   async findOne(q){reads++;assert.equal(q._id,'2026-12-06:global');assert.equal(q.scope,'global');return {attempts:3,responses:2,prompt_tokens:1000000,completion_tokens:1000000,unknown_usage_responses:1,private:'never returned'};},
   find(q,options){
    assert.equal(q.scope,'account');assert.match(q.day.$lt,/^\d{4}-\d{2}-\d{2}$/);assert.equal(options.projection._id,1);
    return {sort(){return {limit(n){assert.equal(n,1001);return {toArray:async()=>Array.from({length:1001},(_,i)=>({_id:String(i)}))};}};}};
   }
  };
 }};
 const deps={'@/lib/mongodb':{getDb:async()=>D},'@/lib/rbac':{requireAdmin:async()=>actor?.role==='admin'?actor:null}};
 const ctx=vm.createContext({Response,URL,process:{env}});
 const mod=new vm.SourceTextModule(source,{context:ctx});
 await mod.link(s=>new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v);},{context:ctx}));await mod.evaluate();
 return {call:day=>mod.namespace.GET({url:'https://example.test/api/admin/ai-usage?day='+day}),reads:()=>reads};
}
test('AI usage denies guest and nonadmin before reading usage records',async()=>{for(const actor of [null,{role:'pro'},{role:'subAdmin'}]){const f=await fixture(actor);assert.equal((await f.call('2026-12-06')).status,403);assert.equal(f.reads(),0);}});
test('AI usage exposes only aggregate counts and conditional cost estimates',async()=>{
 const f=await fixture({role:'admin'},{GROQ_INPUT_USD_PER_MILLION:'0.17',GROQ_OUTPUT_USD_PER_MILLION:'0.36'});
 const r=await f.call('2026-12-06'),body=await r.json();
 assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(body.estimatedKnownUsageUsd,0.53);assert.equal(body.unaccountedAttempts,1);assert.equal(body.estimateComplete,false);assert.equal(body.private,undefined);assert.equal(body.retentionReview.accountRows,1000);assert.equal(body.retentionReview.hasMore,true);assert.equal(body.retentionReview.automaticDeletion,false);
 const g=await fixture({role:'admin'});assert.equal((await (await g.call('2026-12-06')).json()).estimatedKnownUsageUsd,null);
 assert.equal((await g.call('2026-02-30')).status,400);assert.equal(g.reads(),1);
});
