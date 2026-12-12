import test from 'node:test';
import assert from 'node:assert/strict';
import {profilePatch,clientProfileView} from '../lib/client-profile.mjs';
test('homeowner profile accepts and trims editable fields only',()=>{
 assert.deepEqual(profilePatch({firstName:' Jane ',lastName:' Smith ',street:'123 Main St',zipcode:'30303',role:'admin',userId:'other',verifiedEmail:true,phone:'other',email:'other@example.test'}),{firstName:'Jane',lastName:'Smith',street:'123 Main St',zipcode:'30303'});
});
test('invalid profile values rejected before update',()=>{
 for(const body of [null,[],{firstName:{}},{city:'a'.repeat(101)},{zipcode:'abc'},{street:'a\nb'},{verifiedPhone:true}])assert.throws(()=>profilePatch(body));
 assert.deepEqual(profilePatch({address2:'',zipcode:'30303-1234'}),{address2:'',zipcode:'30303-1234'});
});
test('profile view uses authenticated account contact and legacy name',()=>{
 const user={id:'u',name:'Jane Smith',email:'real@example.test',phone:'+14045550123',verifiedEmail:false};
 const view=clientProfileView(user,{id:'p',userId:'other',email:'fake@example.test',verifiedEmail:true,verifiedPhone:true,password:'secret',street:'Main'});
 assert.equal(view.userId,'u');assert.equal(view.email,user.email);assert.equal(view.phone,user.phone);assert.equal(view.verifiedEmail,false);assert.equal(view.verifiedPhone,false);assert.equal(view.firstName,'Jane');assert.equal(view.lastName,'Smith');assert.equal(view.password,undefined);
});

import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
async function routeFixture(options={}){
 const actor={id:'u',role:'client',name:'Jane Smith',email:'real@example.test',tokenVersion:0};
 const user={...actor,_id:'account-db',status:'active'};
 let profile=options.missing?null:{_id:'profile-db',id:'profile',userId:'u',firstName:'Jane',lastName:'Smith',paymentGrants:{retain:5},...options.profile};
 const writes=[];
 const D={collection:name=>({
  findOne:async q=>{
   if(name==='users')return q._id?.$ne?(options.duplicateUser?{_id:'other'}:null):user;
   if(q._id?.$ne)return options.duplicateProfile?{_id:'other'}:null;
   if(q.$or&&options.collision)return {_id:'client-profile:u',userId:'other'};
   return profile;
  },
  insertOne:async row=>{writes.push({name,row});profile=row;},
  updateOne:async(q,u)=>{writes.push({name,q,u});if(options.stale&&name==='client_profiles')return {matchedCount:0};Object.assign(name==='users'?user:profile,u.$set);return {matchedCount:1};}
 })};
 const context=vm.createContext({Date,Response});
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>Response.json(body,{status})},'@/lib/jwt':{getUserFromRequest:async()=>actor},'@/lib/client-profile.mjs':{profilePatch,clientProfileView}};
 const mod=new vm.SourceTextModule(await readFile(new URL('../app/api/client/profile/route.js',import.meta.url),'utf8'),{context});
 await mod.link(s=>new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v)},{context}));await mod.evaluate();
 return {writes,account:()=>user,storedProfile:()=>profile,read:()=>mod.namespace.GET({}),save:body=>mod.namespace.PUT({json:async()=>body})};
}
test('homeowner profile denies ambiguous account and profile identities without writes',async()=>{
 for(const options of [{duplicateUser:true},{duplicateProfile:true}]){
  const f=await routeFixture(options);assert.equal((await f.read()).status,409);
  assert.equal((await f.save({city:'Atlanta'})).status,409);assert.equal(f.writes.length,0);
 }
});
test('homeowner profile update binds exact document and preserves accounting fields',async()=>{
 const f=await routeFixture();const res=await f.save({firstName:'Janet',paymentGrants:{},userId:'other'});
 assert.equal(res.status,200);
 const w=f.writes[0];assert.equal(w.q._id,'profile-db');assert.equal(w.q.userId,'u');assert.equal(w.q.updatedAt,null);
 assert.equal(Object.hasOwn(w.u.$set,'paymentGrants'),false);assert.equal(f.writes[1].q._id,'account-db');
 const stale=await routeFixture({stale:true});assert.equal((await stale.save({firstName:'New'})).status,409);assert.equal(stale.writes.length,1);
});
test('homeowner can update profile fields without adding a phone when the account has none',async()=>{
 const f=await routeFixture();
 assert.equal(Object.hasOwn(f.account(),'phone'),false);
 const saved=await f.save({city:'Atlanta'});
 assert.equal(saved.status,200);
 assert.equal(Object.hasOwn(f.account(),'phone'),false);
 assert.equal(Object.hasOwn(f.storedProfile(),'phone'),false);
 assert.equal((await saved.json()).profile.phone,'');

 const reloaded=await f.read();
 assert.equal(reloaded.status,200);
 assert.equal((await reloaded.json()).profile.phone,'');
});
test('homeowner changing one profile field preserves saved details after reload',async()=>{
 const savedFields={firstName:'Jane',lastName:'Smith',street:'123 Main St',address2:'Unit 4',city:'Atlanta',state:'GA',zipcode:'30303'};
 const f=await routeFixture({profile:savedFields});
 const saved=await f.save({city:'Decatur'});
 assert.equal(saved.status,200);
 const savedBody=await saved.json();
 assert.deepEqual(
  Object.fromEntries(Object.keys(savedFields).map(field=>[field,f.storedProfile()[field]])),
  {...savedFields,city:'Decatur'}
 );
 assert.deepEqual(
  Object.fromEntries(Object.keys(savedFields).map(field=>[field,savedBody.profile[field]])),
  {...savedFields,city:'Decatur'}
 );

 const reloaded=await f.read();
 assert.equal(reloaded.status,200);
 const reloadedBody=await reloaded.json();
 assert.deepEqual(
  Object.fromEntries(Object.keys(savedFields).map(field=>[field,reloadedBody.profile[field]])),
  {...savedFields,city:'Decatur'}
 );
});
test('homeowner changing one name keeps account and profile names aligned after reload',async()=>{
 for(const options of [{profile:{firstName:'Jane',lastName:'Smith'}},{missing:true}]){
  const f=await routeFixture(options);
  const saved=await f.save({firstName:'Janet'});
  assert.equal(saved.status,200);
  const savedBody=await saved.json();
  assert.deepEqual(
   {firstName:f.storedProfile().firstName,lastName:f.storedProfile().lastName},
   {firstName:'Janet',lastName:'Smith'}
  );
  assert.equal(f.account().firstName,'Janet');
  assert.equal(f.account().lastName,'Smith');
  assert.equal(f.account().name,'Janet Smith');
  assert.deepEqual(
   {firstName:savedBody.profile.firstName,lastName:savedBody.profile.lastName},
   {firstName:'Janet',lastName:'Smith'}
  );
  assert.equal(savedBody.user.name,'Janet Smith');

  const reloaded=await f.read();
  assert.equal(reloaded.status,200);
  const reloadedBody=await reloaded.json();
  assert.deepEqual(
   {firstName:reloadedBody.profile.firstName,lastName:reloadedBody.profile.lastName},
   {firstName:'Janet',lastName:'Smith'}
  );
  assert.equal(f.account().name,'Janet Smith');
 }
});
test('missing homeowner profile refuses deterministic identity collision and creates only a fresh record',async()=>{
 const f=await routeFixture({missing:true,collision:true});assert.equal((await f.save({city:'Atlanta'})).status,409);assert.equal(f.writes.length,0);
 const fresh=await routeFixture({missing:true});assert.equal((await fresh.save({city:'Atlanta'})).status,200);assert.equal(fresh.writes[0].row.userId,'u');
});
