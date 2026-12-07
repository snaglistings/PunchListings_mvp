import test from 'node:test';
import assert from 'node:assert/strict';
import {redeemReferral,reconcilePendingReferrals} from '../lib/referral-ledger.mjs';
import {recoverGoogleRegistrationReferral} from '../lib/google-registration.mjs';
import {reconcileGoogleRegistrationReferrals} from '../lib/google-referral-recovery.mjs';
const now=new Date('2026-12-07T12:00:00Z');
const env={APP_ENV:'production',NODE_ENV:'production',NEXT_RUNTIME:'nodejs',GOOGLE_OAUTH_STORAGE_QUALIFIED:'true',GOOGLE_OAUTH_REGISTRATION_QUALIFIED:'true',GOOGLE_OAUTH_REFERRAL_RECOVERY_APPROVED:'true'};
function fixture(){
 const rows={users:[{_id:'u1-doc',id:'u1',role:'pro',status:'active'}],pro_profiles:[{_id:'p1-doc',id:'p1',userId:'u1',credits:20},{_id:'p2-doc',id:'p2',userId:'u2',credits:5,referralCode:'PRO-ABCDE'}],settings:[{id:'global',referrerBonus:10,refereeBonus:20}],google_registration_referrals:[{_id:'u1',userId:'u1',userRecordId:'u1-doc',profileId:'p1',profileRecordId:'p1-doc',code:'PRO-ABCDE',status:'pending',attempts:0,createdAt:now}],referral_redemptions:[],credits_transactions:[],notifications:[]};
 let interrupt=null;
 const get=(r,k)=>k.split('.').reduce((a,v)=>a?.[v],r);
 const set=(r,k,v)=>{const parts=k.split('.'),last=parts.pop();let obj=r;for(const part of parts)obj=obj[part]??={};obj[last]=v;};
 const match=(r,q)=>Object.entries(q).every(([k,v])=>{
  if(k==='$or')return v.some(x=>match(r,x));
  const value=get(r,k);
  if(v&&typeof v==='object'&&Object.hasOwn(v,'$exists'))return (value!==undefined)===v.$exists;
  if(v&&typeof v==='object'&&Object.hasOwn(v,'$lte'))return value<=v.$lte;
  return v===null?value==null:value===v;
 });
 const fail=(name,kind,row)=>{if(interrupt?.(name,kind,row)){interrupt=null;throw Error('synthetic interruption');}};
 return {rows,interrupt:fn=>{interrupt=fn;},collection(name){assert.ok(Object.hasOwn(rows,name),name);const list=rows[name];return {
  find:q=>{const cursor={sort:()=>cursor,limit:n=>({toArray:async()=>structuredClone(list.filter(r=>match(r,q)).slice(0,n))})};return cursor;},
  findOne:async q=>structuredClone(list.find(r=>match(r,q))??null),
  insertOne:async r=>{fail(name,'before_insert',r);if(list.some(x=>x._id===r._id))throw Object.assign(Error('duplicate'),{code:11000});list.push(structuredClone(r));return {insertedId:r._id};},
  updateOne:async(q,u,opts)=>{let r=list.find(x=>match(x,q));if(!r&&opts?.upsert){r={...q,...structuredClone(u.$setOnInsert)};list.push(r);fail(name,'after_upsert',r);return {matchedCount:0,modifiedCount:0};}if(!r)return {matchedCount:0,modifiedCount:0};if(u.$inc)for(const [k,v] of Object.entries(u.$inc))set(r,k,(get(r,k)??0)+v);if(u.$set)for(const [k,v] of Object.entries(u.$set))set(r,k,v);if(u.$unset)for(const k of Object.keys(u.$unset))delete r[k];fail(name,'after_update',r);return {matchedCount:1,modifiedCount:1};}
 };}};
}
const run=(D,t=now)=>reconcileGoogleRegistrationReferrals(D,redeemReferral,{env,now:t});
const later=new Date(now.getTime()+300001);
function settled(D){assert.deepEqual(D.rows.pro_profiles.map(r=>r.credits),[40,15]);assert.equal(D.rows.referral_redemptions.length,1);assert.equal(D.rows.referral_redemptions[0].state,'completed');assert.deepEqual(D.rows.credits_transactions.map(r=>r.amount).sort((a,b)=>a-b),[10,20]);assert.equal(D.rows.notifications.length,1);assert.equal(D.rows.google_registration_referrals[0].status,'completed');}
test('actual recovery invokes original ledger and concurrent replay grants exactly once',async()=>{
 const D=fixture();await Promise.all([run(D),run(D),recoverGoogleRegistrationReferral(D,'u1',redeemReferral)]);settled(D);await run(D,later);await reconcilePendingReferrals(D,{now:later});settled(D);
});
test('actual ledger recovers a failure before claim and a lost acknowledgement after each financial write',async()=>{
 for(const [collection,kind,id] of [['referral_redemptions','before_insert'],['pro_profiles','after_update','p1'],['pro_profiles','after_update','p2'],['credits_transactions','after_upsert'],['notifications','after_upsert'],['referral_redemptions','after_update']]){
  const D=fixture();D.interrupt((n,k,r)=>n===collection&&k===kind&&(!id||r.id===id));
  assert.equal((await run(D)).pending,1);assert.equal(D.rows.google_registration_referrals[0].status,'pending');
  await run(D,later);await reconcilePendingReferrals(D,{now:later});settled(D);
 }
});
test('replacement between recovery validation and ledger entry is denied for either record',async()=>{
 for(const name of ['users','pro_profiles']){
  const D=fixture();await assert.rejects(recoverGoogleRegistrationReferral(D,'u1',async(...args)=>{D.rows[name][0]._id='replacement';return redeemReferral(...args);}));
  assert.equal(D.rows.google_registration_referrals[0].status,'pending');assert.deepEqual(D.rows.pro_profiles.map(r=>r.credits),[20,5]);assert.equal(D.rows.referral_redemptions.length,0);
 }
});
