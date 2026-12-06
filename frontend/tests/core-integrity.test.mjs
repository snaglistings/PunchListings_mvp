import test from 'node:test';
import assert from 'node:assert/strict';
import {ownsJob,ownsPro,isAdmin,profilePatch,publicProfile,privateProfile,publicJob,publicLead,canSeeLead,ownedProfile} from '../lib/core-integrity.mjs';
const u={id:'u',role:'pro'},p={id:'p',userId:'u'},l={clientId:'c',revealedBy:['p'],email:'private',phone:'private',address:'private',details:'private'};
test('role and ownership boundaries',()=>{assert.equal(ownsPro(u,p),true);assert.equal(ownsPro({...u,id:'other'},p),false);assert.equal(ownsJob(u,{clientId:'u'}),false);assert.equal(isAdmin({role:'moderator'}),false)});
test('profile patch rejects protected fields',()=>assert.deepEqual(profilePatch({businessName:'A',credits:999,rating:5,verifiedEmail:true,userId:'other','credits.x':1}),{businessName:'A'}));
test('public projections omit private fields',()=>{assert.deepEqual(publicLead(l),{});assert.deepEqual(publicJob({id:'j',address:'private',clientId:'c'}),{id:'j'});assert.deepEqual(publicProfile({id:'p',credits:10,street:'private'}),{id:'p',portfolio:[]})});
test('lead contact only for owner or actual buyer',()=>{assert.equal(canSeeLead(u,l,p),true);assert.equal(canSeeLead({...u,id:'other'},l,p),false);assert.equal(canSeeLead({id:'c',role:'client'},l,null),true);assert.equal(canSeeLead(null,l,null),false)});
test('profile lookup constrains authenticated user and rejects object IDs',async()=>{const D={collection:()=>({findOne:q=>q})};assert.deepEqual(await ownedProfile(D,u,'p'),{userId:'u',$or:[{id:'p'},{userId:'p'}]});assert.equal(await ownedProfile(D,u,{$ne:null}),null)});

test('financial markers cannot be set by profile patch or exposed in owner projection',()=>{const markers=Object.fromEntries(['paymentGrants','couponGrants','refundGrants','referralGrants','adminAdjustmentGrants','reversalSettlements','boostAccountingPending'].map(k=>[k,{secret:1}]));assert.deepEqual(profilePatch({...markers,credits:999,businessName:'A'}),{businessName:'A'});assert.deepEqual(privateProfile({...markers,credits:10,id:'p'}),{credits:10,id:'p'});});
