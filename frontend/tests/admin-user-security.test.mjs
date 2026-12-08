import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {profilePatch,pick} from '../lib/core-integrity.mjs';
async function fixture(actorRole,targetRole='pro',options={}){
 const writes=[],user={_id:'user-db',id:'target',role:targetRole,email:'old@example.test',tokenVersion:0,verifiedEmail:true,status:options.status??'active'};
 const profile={_id:'profile-db',id:'profile',userId:'target',paymentGrants:{x:20},reversalSettlements:{x:{journal:[{version:1}]}}};
 const D={collection:name=>({findOne:async q=>{
  if(name==='users'&&q.email?.$regex){return options.conflictEmail&&new RegExp(q.email.$regex,q.email.$options).test(options.conflictEmail)?{_id:'other-doc'}:null;}
  if(q._id?.$ne)return ((name==='users'&&options.duplicateUser)||(name!=='users'&&options.duplicateProfile))?{_id:'duplicate'}:null;
  return name==='users'?(q.id==='target'?user:null):profile;
 },updateOne:async(q,u)=>{writes.push({name,q,u});return {matchedCount:name!=='users'&&options.stale?0:1};}})};
 const context=vm.createContext({Date,Response});
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>Response.json(body,{status}),stripPwd:x=>x,homeProScore:()=>0},'@/lib/rbac':{requireAdminOrSubAdmin:async()=>['admin','subAdmin'].includes(actorRole)?{id:'admin-actor',role:actorRole}:null},'@/lib/audit':{logAudit:async()=>{},ipFromReq:()=>''},uuid:{v4:()=>'approval-revision'},'@/lib/core-integrity.mjs':{profilePatch,pick}};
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

test('pending professional activation alone persists exact approval intent',async()=>{for(const actor of ['admin','subAdmin']){const f=await fixture(actor,'pro',{status:'pending'});assert.equal((await f.call({status:'active'})).status,200);const w=f.writes[0];assert.equal(w.q.status,'pending');assert.equal(w.u.$inc.tokenVersion,1);const e=w.u.$set.approvalEmailIntent;assert.equal(e.approvedBy,'admin-actor');assert.equal(e.profileDocumentId,'profile-db');assert.equal(e.destination,'old@example.test');assert.equal(e.tokenVersion,1);assert.equal(w.u.$set.approvalEmailPending,true);}for(const [role,status] of [['pro','active'],['pro','suspended'],['client','pending']]){const f=await fixture('admin',role,{status});assert.equal((await f.call({status:'active'})).status,200);assert.equal(f.writes[0].u.$set.approvalEmailIntent,undefined);}const f=await fixture('admin','pro',{status:'pending'});assert.equal((await f.call({status:'active',email:'changed@example.test'})).status,409);assert.equal(f.writes.length,0);});

test('same normalized email does not invalidate verified destination or revoke sessions',async()=>{
 const f=await fixture('admin');assert.equal((await f.call({email:' OLD@EXAMPLE.TEST '})).status,200);
 const w=f.writes[0];assert.equal(w.u.$set.email,'old@example.test');assert.equal(w.u.$inc,undefined);assert.equal(w.u.$set.verifiedEmail,undefined);
 assert.equal(f.writes.length,1);
});
test('case-insensitive email collision denies update before writes; regex metacharacters are literal',async()=>{
 for(const email of ['NEW@example.test','old@example.test']){
 const f=await fixture('admin','pro',{conflictEmail:email.toUpperCase()});
 assert.equal((await f.call({email})).status,409);assert.equal(f.writes.length,0);}
 const f=await fixture('admin','pro',{conflictEmail:'axplus@example.test'});
 assert.equal((await f.call({email:'a.plus@example.test'})).status,200);
 const g=await fixture('admin','pro',{conflictEmail:'A.PLUS@EXAMPLE.TEST'});
 assert.equal((await g.call({email:'a.plus@example.test'})).status,409);assert.equal(g.writes.length,0);
});
