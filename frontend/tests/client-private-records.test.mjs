import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as helpers from '../lib/client-private-records.mjs';

const owner={id:'owner',role:'client'};
const original={_id:'client-doc',userId:'owner',favorites:['professional'],moodboard:[{id:'item',url:'https://fixture.test/photo'},'https://fixture.test/legacy']};
function fixture(rows=[original],stale=false){
 const writes=[],reads=[];
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const match=(row,q)=>Object.entries(q).every(([k,v])=>v&&typeof v==='object'&&'$ne' in v?row[k]!==v.$ne:v&&typeof v==='object'&&'$eq' in v?same(row[k],v.$eq):v&&typeof v==='object'&&'$exists' in v?Object.hasOwn(row,k)===v.$exists:row[k]===v);
 const D={collection:name=>({
  findOne:async q=>{reads.push([name,q]);return rows.find(row=>match(row,q))||null;},
  find:()=>({toArray:async()=>[{id:'professional',businessName:'Fixture',reviewsCount:1,credits:99,userId:'private',email:'private@fixture.test',paymentGrants:{secret:true}}]}),
  updateOne:async(q,p,o)=>{writes.push([name,q,p,o]);return {matchedCount:stale?0:1};},
 })};
 return {D,writes,reads};
}
async function load(path,D,actor){
 const context=vm.createContext({URL,Date});
 const bindings={'@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>({body,status})},'@/lib/jwt':{getUserFromRequest:async()=>actor},'@/lib/client-private-records.mjs':helpers,'uuid':{v4:()=> 'new-item'}};
 const route=new vm.SourceTextModule(await readFile(new URL('../app/api/'+path+'/route.js',import.meta.url),'utf8'),{context});
 await route.link(name=>new vm.SyntheticModule(Object.keys(bindings[name]),function(){for(const [k,v] of Object.entries(bindings[name]))this.setExport(k,v)},{context}));
 await route.evaluate();return route.namespace;
}
const req=(body={},userId='owner')=>({url:'https://fixture.test/api?userId='+userId,json:async()=>body});
const params=(key,id)=>({params:Promise.resolve({[key]:id})});
const body={userId:'owner',proId:'professional',url:'https://fixture.test/new'};
async function exercise(D,actor){
 const f=await load('favorites',D,actor),fi=await load('favorites/[proId]',D,actor),m=await load('moodboard',D,actor),mi=await load('moodboard/[itemId]',D,actor);
 return Promise.all([f.GET(req()),f.POST(req(body)),fi.DELETE(req(),params('proId','professional')),m.GET(req()),m.POST(req(body)),mi.PATCH(req({note:'x'}),params('itemId','item')),mi.DELETE(req(),params('itemId','item'))]);
}
test('private homeowner routes deny guests, other accounts and wrong roles before database access',async()=>{
 for(const actor of [null,{id:'foreign',role:'client'},{id:'owner',role:'pro'}]){
  const f=fixture(),out=await exercise(f.D,actor);
  assert.ok(out.every(x=>x.status===403));
  assert.equal(f.reads.length,0);assert.equal(f.writes.length,0);
 }
});
test('duplicate homeowner profiles are rejected for all seven operations',async()=>{
 const f=fixture([original,{...original,_id:'duplicate'}]),out=await exercise(f.D,owner);
 assert.ok(out.every(x=>x.status===409));assert.equal(f.writes.length,0);
});
test('authorized favorites expose only card fields and bind mutations to profile document',async()=>{
 const f=fixture(),list=await load('favorites',f.D,owner),item=await load('favorites/[proId]',f.D,owner);
 const row=(await list.GET(req())).body[0];
 assert.equal(row.businessName,'Fixture');assert.equal(row.credits,undefined);assert.equal(row.email,undefined);assert.equal(row.userId,undefined);assert.equal(row.paymentGrants,undefined);
 assert.equal((await list.POST(req(body))).status,200);
 assert.equal((await item.DELETE(req(),params('proId','professional'))).status,200);
 for(const w of f.writes)assert.deepEqual({...w[1]},{_id:'client-doc',userId:'owner'});
});
test('legacy moodboard IDs are stable and edits use exact snapshot predicates',async()=>{
 const f=fixture(),list=await load('moodboard',f.D,owner),item=await load('moodboard/[itemId]',f.D,owner);
 const first=(await list.GET(req())).body,second=(await list.GET(req())).body;
 assert.equal(first[1].id,second[1].id);assert.ok(first[1].id.startsWith('legacy-'));
 assert.equal((await list.POST(req(body))).status,201);
 assert.equal((await item.PATCH(req({note:'updated'}),params('itemId',first[1].id))).status,200);
 assert.equal((await item.DELETE(req(),params('itemId',first[1].id))).status,200);
 for(const w of f.writes){assert.equal(w[1]._id,'client-doc');assert.equal(w[1].userId,'owner');assert.deepEqual(w[1].moodboard.$eq,original.moodboard);}
});
test('duplicate moodboard IDs never mutate and stale writes return conflict',async()=>{
 const dup=fixture([{...original,moodboard:[{id:'item'},{id:'item'}]}]),item=await load('moodboard/[itemId]',dup.D,owner);
 assert.equal((await item.PATCH(req({note:'x'}),params('itemId','item'))).status,409);
 assert.equal((await item.DELETE(req(),params('itemId','item'))).status,409);
 assert.equal(dup.writes.length,0);
 const stale=fixture([original],true),out=await exercise(stale.D,owner);
 assert.deepEqual(out.map(x=>x.status),[200,409,409,200,409,409,409]);
});
