import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
async function fixture(role,fail=false){
 let reads=0,limit,projection;
 const rows=[{status:'sent',provider:'twilio',mock:false,createdAt:'2026-12-01T00:00:00Z',body:'private code',to:'+15555550100',from:'+15555550101',sid:'private-sid',error:'private error',extra:'private extra'},{status:'private status',provider:'private provider',mock:'private mock',createdAt:'private date'}];
 const D={collection:()=>({find:(q,opts)=>{reads++;projection=opts.projection;return {sort:()=>({limit:n=>{limit=n;return {toArray:async()=>{if(fail)throw Error('private database details');return rows;}};}})};}})};
 const context=vm.createContext({URL,Response,Date});
 const m=new vm.SourceTextModule(await readFile(new URL('../app/api/sms-logs/route.js',import.meta.url),'utf8'),{context});
 const deps={'@/lib/api-helpers':{db:async()=>D},'@/lib/rbac':{requireAdminOrSubAdmin:async()=>['admin','subAdmin'].includes(role)?{role}:null}};
 await m.link(s=>new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v);},{context}));await m.evaluate();
 return {call:async(query='')=>m.namespace.GET({url:'https://example.test/api/sms-logs'+query}),reads:()=>reads,limit:()=>limit,projection:()=>projection};
}
test('SMS audit denies unauthorized roles without reading records',async()=>{
 for(const role of [null,'client','pro','moderator']){
  const f=await fixture(role);assert.equal((await f.call()).status,403);assert.equal(f.reads(),0);
 }
});
test('SMS audit returns only normalized diagnostics even for unsafe historical records',async()=>{
 for(const role of ['admin','subAdmin']){
  const f=await fixture(role);const res=await f.call('?limit=999');assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');assert.equal(f.limit(),200);
  assert.deepEqual(Object.keys(f.projection()).sort(),['_id','createdAt','mock','provider','status']);
  const body=await res.json();assert.deepEqual(body,[{status:'sent',provider:'twilio',mock:false,createdAt:'2026-12-01T00:00:00.000Z'},{status:'unknown',provider:'unknown',mock:null,createdAt:null}]);
 }
});
test('SMS audit bounds pagination and hides database errors',async()=>{
 const f=await fixture('admin');await f.call('?limit=-5');assert.equal(f.limit(),1);await f.call('?limit=bad');assert.equal(f.limit(),50);
 const g=await fixture('admin',true);const res=await g.call();assert.equal(res.status,500);assert.deepEqual(await res.json(),{error:'SMS logs unavailable'});
});
