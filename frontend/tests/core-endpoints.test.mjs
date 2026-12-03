import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as core from '../lib/core-integrity.mjs';

async function route(path,actor,records={}){
 const writes=[];
 const D={collection:name=>({
  findOne:async q=> (records[name]||[]).find(row=>Object.entries(q).every(([k,v])=>k==='$or'?v.some(x=>Object.entries(x).every(([a,b])=>row[a]===b)):row[k]===v))||null,
  updateOne:async (...args)=>{writes.push([name,...args]);return {matchedCount:1}},
  updateMany:async (...args)=>{writes.push([name,...args]);return {matchedCount:1}},
  insertOne:async (...args)=>{writes.push([name,...args])},
 })};
 const ctx=vm.createContext({URL,Date,console,Response,Request});
 const source=await readFile(new URL('../app/api/'+path+'/route.js',import.meta.url),'utf8');
 const m=new vm.SourceTextModule(source,{context:ctx});
 const deps={
 '@/lib/core-integrity.mjs':core,
 '@/lib/jwt':{getUserFromRequest:async()=>actor},
 '@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>({body,status}),stripPwd:x=>x,homeProScore:()=>0},
 '@/lib/mongodb':{getDb:async()=>D},
 '@/lib/email':{sendEmail:async()=>{}},
 'uuid':{v4:()=> 'fixture'},
 };
 await m.link(async spec=>{
  const values=deps[spec];if(!values)throw Error('Unexpected dependency '+spec);
  return new vm.SyntheticModule(Object.keys(values),function(){for(const [k,v] of Object.entries(values))this.setExport(k,v)}, {context:ctx});
 });
 await m.evaluate();return {api:m.namespace,writes};
}
const req=body=>new Request('https://example.test/api',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
const params=id=>({params:Promise.resolve({id})});
test('settings denies non-admin before writes',async()=>{
 const {api,writes}=await route('settings',{id:'c',role:'client'});
 assert.equal((await api.PUT(req({siteName:'X'}))).status,403);assert.equal(writes.length,0);
});
test('settings accepts admin branding labels and rejects injected keys',async()=>{
 const {api,writes}=await route('settings',{id:'a',role:'admin'},{settings:[{id:'global',headerLabels:{findPros:'Find'}}]});
 assert.equal((await api.PUT(req({headerLabels:{findPros:'Search'}}))).status,200);
 assert.equal(writes[0][2].$set.headerLabels.findPros,'Search');
 assert.equal((await api.PUT(req({'headerLabels.secret':'x'}))).status,400);assert.equal(writes.length,1);
});
test('profile update denies another professional and strips protected fields',async()=>{
 const records={pro_profiles:[{id:'p',userId:'u'}]};
 const denied=await route('pros/[id]',{id:'other',role:'pro'},records);
 assert.equal((await denied.api.PUT(req({credits:999}),params('p'))).status,403);assert.equal(denied.writes.length,0);
 const owner=await route('pros/[id]',{id:'u',role:'pro'},records);
 assert.equal((await owner.api.PUT(req({credits:999,hourlyRate:80,avatarUrl:'https://example.test/a'}),params('u'))).status,200);
 assert.equal(owner.writes[0][1].id,'p');assert.equal(owner.writes[0][2].$set.hourlyRate,80);assert.equal(owner.writes[0][2].$set.credits,undefined);
});
test('job detail hides private fields from guests and returns them to owner',async()=>{
 const records={jobs:[{id:'j',clientId:'c',status:'open',address:'private'}]};
 const guest=await route('jobs/[id]',null,records);
 assert.equal((await guest.api.GET(req({}),params('j'))).body.address,undefined);
 const owner=await route('jobs/[id]',{id:'c',role:'client'},records);
 assert.equal((await owner.api.GET(req({}),params('j'))).body.address,'private');
 assert.equal((await guest.api.PATCH(req({status:'completed'}),params('j'))).status,403);assert.equal(guest.writes.length,0);
});
test('notification read constrains mutation to actor',async()=>{
 const guest=await route('notifications/[id]/read',null);
 assert.equal((await guest.api.PATCH(req({}),params('n'))).status,401);assert.equal(guest.writes.length,0);
 const owner=await route('notifications/[id]/read',{id:'u',role:'client'});
 assert.equal((await owner.api.PATCH(req({}),params('n'))).status,200);
 assert.equal(owner.writes[0][1].userId,'u');
});
