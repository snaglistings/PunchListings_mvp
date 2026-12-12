import test from 'node:test';
import assert from 'node:assert/strict';
import {ownsJob,ownsPro,isAdmin,profilePatch,publicProfile,privateProfile,publicJob,publicLead,canSeeLead,ownedProfile} from '../lib/core-integrity.mjs';
const u={id:'u',role:'pro'},p={id:'p',userId:'u'},l={clientId:'c',revealedBy:['p'],email:'private',phone:'private',address:'private',details:'private'};
test('role and ownership boundaries',()=>{assert.equal(ownsPro(u,p),true);assert.equal(ownsPro({...u,id:'other'},p),false);assert.equal(ownsJob(u,{clientId:'u'}),false);assert.equal(isAdmin({role:'moderator'}),false)});
test('profile patch rejects protected fields',()=>assert.deepEqual(profilePatch({businessName:'A',credits:999,rating:5,verifiedEmail:true,userId:'other','credits.x':1}),{businessName:'A'}));
test('public projections omit private fields',()=>{assert.deepEqual(publicLead(l),{});assert.deepEqual(publicJob({id:'j',address:'private',clientId:'c'}),{id:'j'});assert.deepEqual(publicProfile({id:'p',credits:10,street:'private'}),{id:'p',portfolio:[]})});
test('public professional profile keeps phone verification private while retaining its status',()=>{
 const phone='+14045550177',verifiedAt=new Date('2026-12-12T00:00:00Z');
 const result=publicProfile({
  id:'p',businessName:'Pro',phone,verifiedPhone:true,verifiedPhoneAt:verifiedAt,
  verifiedPhoneDestination:phone,businessPhone:'+14045550199',
 });
 assert.equal(result.verifiedPhone,true);
 assert.equal(Object.hasOwn(result,'phone'),false);
 assert.equal(Object.hasOwn(result,'verifiedPhoneAt'),false);
 assert.equal(Object.hasOwn(result,'verifiedPhoneDestination'),false);
 assert.equal(JSON.stringify(result).includes(phone),false);
});
test('lead contact only for owner or actual buyer',()=>{assert.equal(canSeeLead(u,l,p),true);assert.equal(canSeeLead({...u,id:'other'},l,p),false);assert.equal(canSeeLead({id:'c',role:'client'},l,null),true);assert.equal(canSeeLead(null,l,null),false)});
test('profile lookup binds exact document and rejects ambiguous identities and injected IDs',async()=>{
 const profile={_id:'db-p',...p};let rows=[profile],reads=0;
 const match=(row,q)=>Object.entries(q).every(([k,v])=>k==='$or'?v.some(x=>match(row,x)):v&&typeof v==='object'&&'$ne' in v?row[k]!==v.$ne:row[k]===v);
 const D={collection:()=>({findOne:async q=>{reads++;return rows.find(r=>match(r,q))??null;}})};
 for(const alias of ['p','u'])assert.equal((await ownedProfile(D,u,alias))._id,'db-p');
 for(const bad of [{$ne:null},'',null,'other'])assert.equal(await ownedProfile(D,u,bad),null);
 const before=reads;assert.equal(await ownedProfile(D,{id:{$ne:null},role:'pro'},'p'),null);assert.equal(reads,before);
 for(const other of [{_id:'other',id:'p',userId:'foreign'},{_id:'other',id:'p2',userId:'u'},{_id:'other',id:'u',userId:'foreign'},{_id:'other',id:'x',userId:'p'}]){
  rows=[profile,other];assert.equal(await ownedProfile(D,u,'p'),null);assert.equal(await ownedProfile(D,u,'u'),null);
 }
 rows=[{id:'p',userId:'u'}];assert.equal(await ownedProfile(D,u,'p'),null);
});

test('financial markers cannot be set by profile patch or exposed in owner projection',()=>{const markers=Object.fromEntries(['paymentGrants','couponGrants','refundGrants','referralGrants','adminAdjustmentGrants','reversalSettlements','boostAccountingPending'].map(k=>[k,{secret:1}]));assert.deepEqual(profilePatch({...markers,credits:999,businessName:'A'}),{businessName:'A'});assert.deepEqual(privateProfile({...markers,credits:10,id:'p'}),{credits:10,id:'p'});});
