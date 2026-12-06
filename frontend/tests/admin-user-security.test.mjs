import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {profilePatch,pick} from '../lib/core-integrity.mjs';
async function fixture(actorRole,targetRole='pro',options={}){
 const writes=[],user={_id:'user-db',id:'target',role:targetRole,email:'old@example.test',tokenVersion:0,verifiedEmail:true,status:'active'};
 const profile={_id:'profile-db',id:'profile',userId:'target',paymentGrants:{x:20},reversalSettlements:{x:{journal:[{version:1}]}}};
 const D={collection:name=>({findOne:async q=>{
  if(q._id?.$ne)return ((name==='users'&&options.duplicateUser)||(name!=='users'&&options.duplicateProfile))?{_id:'duplicate'}:null;
  return name==='users'?(q.id==='target'?user:null):profile;
 },updateOne:async(q,u)=>{writes.push({name,q,u});return {matchedCount:name!=='users'&&options.stale?0:1};}})};
 const context=vm.createContext({Date,Response});
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>Response.json(body,{status}),stripPwd:x=>x,homeProScore:()=>0},'@/lib/rbac':{requireAdminOrSubAdmin:async()=>['admin','subAdmin'].includes(actorRole)?{role:actorRole}:null},'@/lib/audit':{logAudit:async()=>{},ipFromReq:()=>''},uuid:{v4:()=>''},'@/lib/core-integrity.mjs':{profilePatch,pick}};
 const m=new vm.SourceTextModule(await readFile(new URL('../app/api/admin/users/[id]/route.js',import.meta.url),'utf8'),{context});
 await m.link(s=>new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v);},{context}));await m.evaluate();
 return {writes,call:body=>m.namespace.PUT({json:async()=>body},{params:Promise.resolve({id:'target'})})};
}
test('delegated administrator cannot grant privileges or edit staff accounts',async()=>{
 for(const [role,body] of [['pro',{role:'admin'}],['pro',{isModerator:true}],['admin',{email:'new@example.test'}],['subAdmin',{name:'Changed'}],['moderator',{name:'Changed'}]]){
  const f=await fixture('subAdmin',role);assert.equal((await f.call(body)).status,403);assert.equal(f.writes.length,0);
 }
});
test('profile changes exclude protected fields and dotted database paths',async()=>{
 const f=await fixture('subAdmin');assert.equal((await f.call({name:'Updated',role:'pro',businessName:'Business',credits:999,verifiedEmail:true,'autoMatch.credits':999})).status,200);
 const patch=f.writes.find(w=>w.name==='pro_profiles').u.$set;
 assert.equal(patch.businessName,'Business');for(const k of ['credits','verifiedEmail','autoMatch.credits'])assert.equal(Object.hasOwn(patch,k),false);
});
test('email change invalidates verification and existing sessions',async()=>{
 const f=await fixture('admin');assert.equal((await f.call({email:'NEW@example.test'})).status,200);
 const u=f.writes[0].u;assert.equal(u.$set.email,'new@example.test');assert.equal(u.$set.verifiedEmail,false);assert.equal(u.$inc.tokenVersion,1);
});

test('ambiguous admin account or profile identity denies update before writes',async()=>{
 for(const options of [{duplicateUser:true},{duplicateProfile:true}]){
  const f=await fixture('admin','pro',options);
  assert.equal((await f.call({name:'New',businessName:'Business'})).status,409);
  assert.equal(f.writes.length,0);
 }
});
test('administrator profile edit binds exact documents and cannot replace financial markers',async()=>{
 const f=await fixture('admin');
 assert.equal((await f.call({businessName:'New',paymentGrants:{},reversalSettlements:{},credits:999})).status,200);
 assert.equal(f.writes[0].q._id,'user-db');
 const w=f.writes.find(x=>x.name==='pro_profiles');
 assert.deepEqual({...w.q},{_id:'profile-db',id:'profile',userId:'target'});
 assert.deepEqual(Object.keys(w.u),['$set']);
 for(const k of ['paymentGrants','reversalSettlements','credits'])assert.equal(Object.hasOwn(w.u.$set,k),false);
 const stale=await fixture('admin','pro',{stale:true});
 assert.equal((await stale.call({businessName:'New'})).status,409);
});
