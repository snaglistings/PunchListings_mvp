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
