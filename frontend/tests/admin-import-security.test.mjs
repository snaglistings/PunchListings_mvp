import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
async function fixture(role='admin',existing=null){
 const writes=[];let sequence=0;
 const D={collection:name=>({findOne:async q=>name==='users'&&existing&&((q.email?.$regex&&new RegExp(q.email.$regex,q.email.$options).test(existing.email))||q.email===existing.email)?existing:null,insertOne:async d=>writes.push({name,d})})};
 const context=vm.createContext({Date,Response,Buffer});
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(b,s=200)=>Response.json(b,{status:s}),stripPwd:x=>x},'@/lib/jwt':{getUserFromRequest:async()=>({id:'staff',role})},'@/lib/audit':{logAudit:async()=>{},ipFromReq:()=>''},bcryptjs:{default:{hash:async()=>'fixture-hash'}},uuid:{v4:()=>String(++sequence)}};
 const m=new vm.SourceTextModule(await readFile(new URL('../app/api/admin/users/import/route.js',import.meta.url),'utf8'),{context});
 await m.link(s=>new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v);},{context}));await m.evaluate();
 return {writes,call:body=>m.namespace.POST({json:async()=>body,headers:{get:()=>null}})};
}
const row={name:'Test',email:'test@example.test',role:'client',password:'fixture-password'};
test('import denies delegated staff and malformed requests before writing',async()=>{
 const f=await fixture('subAdmin');assert.equal((await f.call({content:JSON.stringify([row])})).status,403);
 const g=await fixture();for(const body of [{content:{}},{content:'[]',format:'xml'},{content:'[]',dryRun:'false'},{content:'[null]'},{content:'x'.repeat(1000001)}])assert.equal((await g.call(body)).status,400);
 assert.equal(f.writes.length+g.writes.length,0);
});
test('dry run validates types, roles, password limits and duplicate emails',async()=>{
 const f=await fixture();const res=await f.call({dryRun:true,content:JSON.stringify([row,{...row,email:'TEST@example.test'},{...row,email:'a@example.test',role:'admin'},{...row,email:'b@example.test',password:'1234567'},{...row,email:'c@example.test',name:{}},{...row,email:'d@example.test',password:'x'.repeat(73)}])});
 assert.equal(res.status,200);const b=await res.json();assert.equal(b.wouldImport,1);assert.equal(b.skipped,1);assert.equal(b.errors,4);assert.equal(f.writes.length,0);assert.doesNotMatch(JSON.stringify(b),/fixture-password/);
});
test('valid import creates ordinary user and profile without copying privilege fields',async()=>{
 const f=await fixture();const res=await f.call({content:JSON.stringify([{...row,isModerator:true,verifiedEmail:true,tokenVersion:999}])});
 assert.equal(res.status,200);assert.equal(f.writes.length,2);const u=f.writes[0].d;assert.equal(u.role,'client');assert.equal(u.password,'fixture-hash');assert.equal(u.tokenVersion,0);assert.equal(Object.hasOwn(u,'isModerator'),false);assert.equal(Object.hasOwn(u,'verifiedEmail'),false);
});

test('import skips an existing account without replacing its financial profile and ignores injected markers',async()=>{
 const existing={_id:'old-user',id:'original',email:row.email};
 const f=await fixture('admin',existing);
 const res=await f.call({content:JSON.stringify([{...row,role:'pro',id:'original',credits:999,adminAdjustmentGrants:{x:{state:'accepted'}},paymentGrants:{x:500}}])});
 assert.equal(res.status,200);assert.equal((await res.json()).skipped,1);assert.equal(f.writes.length,0);
 const fresh=await fixture();
 assert.equal((await fresh.call({content:JSON.stringify([{...row,role:'pro',id:'original',credits:999,refundGrants:{x:10},paymentGrants:{x:500}}])})).status,200);
 const profile=fresh.writes.find(x=>x.name==='pro_profiles').d;
 assert.notEqual(profile.id,'original');
 for(const field of ['credits','refundGrants','paymentGrants','adminAdjustmentGrants'])assert.equal(Object.hasOwn(profile,field),false);
});
