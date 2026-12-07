import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileGoogleRegistrationReferrals} from '../lib/google-referral-recovery.mjs';
import {recoverGoogleRegistrationReferral} from '../lib/google-registration.mjs';
import {unlinkGoogleIdentity,createGoogleUnlinkHandler} from '../lib/google-unlink.mjs';
import {resolveLinkedGoogleAccount,googleIdentityKey} from '../lib/google-linked-account.mjs';
import {GOOGLE_ISSUER} from '../lib/google-oidc.mjs';
const env={APP_ENV:'production',NODE_ENV:'production',NEXT_RUNTIME:'nodejs',APP_ORIGIN:'https://example.invalid',GOOGLE_OAUTH_STORAGE_QUALIFIED:'true',GOOGLE_OAUTH_REGISTRATION_QUALIFIED:'true',GOOGLE_OAUTH_REFERRAL_RECOVERY_APPROVED:'true',GOOGLE_OAUTH_UNLINK_APPROVED:'true'};
const now=new Date('2026-12-07T12:00:00Z');
const identity={issuer:GOOGLE_ISSUER,subject:'fixture-subject',email:'owner@example.invalid',emailVerified:true};
const user={_id:'user-doc',id:'user-1',email:identity.email,role:'pro',status:'active',verifiedEmail:true,tokenVersion:2,password:'fixture-hash'};
const profile={_id:'profile-doc',id:'profile-1',userId:user.id};
const link={_id:googleIdentityKey(identity),issuer:identity.issuer,subject:identity.subject,userId:user.id,userRecordId:user._id,accountTokenVersion:2,status:'linked',revokedAt:null};
const intent={_id:user.id,userId:user.id,userRecordId:user._id,profileId:profile.id,profileRecordId:profile._id,code:'PRO-ABCDE',status:'pending',attempts:0,createdAt:now};
const session={inTransaction:()=>true};
function fixture(){
  const rows=structuredClone({users:[user],pro_profiles:[profile],google_auth_identities:[link],google_registration_referrals:[intent]});
  function matches(r,q){return Object.entries(q).every(([k,v])=>{
    if(k==='$or')return v.some(x=>matches(r,x));
    if(v&&typeof v==='object'&&Object.hasOwn(v,'$exists'))return Object.hasOwn(r,k)===v.$exists;
    if(v&&typeof v==='object'&&Object.hasOwn(v,'$lte'))return r[k]<=v.$lte;
    return v===null?r[k]==null:r[k]===v;
  });}
  return {rows,collection(name){assert.ok(Object.hasOwn(rows,name),name);return {
    find:q=>{const found=rows[name].filter(r=>matches(r,q)).map(r=>structuredClone(r));const cursor={sort:()=>cursor,limit:n=>({toArray:async()=>found.slice(0,n)})};return cursor;},
    findOne:async q=>structuredClone(rows[name].find(r=>matches(r,q))||null),
    updateOne:async(q,u)=>{const r=rows[name].find(r=>matches(r,q));if(!r)return {matchedCount:0,modifiedCount:0};if(u.$inc)for(const [k,v] of Object.entries(u.$inc))r[k]+=v;if(u.$set)Object.assign(r,u.$set);if(u.$unset)for(const k of Object.keys(u.$unset))delete r[k];return {matchedCount:1,modifiedCount:1};}
  };}};
}
test('held and build-time referral worker does not read the database',async()=>{
  for(const patch of [{APP_ENV:'staging'},{PUNCHLISTINGS_BUILD:'1'},{GOOGLE_OAUTH_REFERRAL_RECOVERY_APPROVED:'false'}]){
    const r=await reconcileGoogleRegistrationReferrals({collection:()=>assert.fail('DB access')},()=>assert.fail('grant'),{env:{...env,...patch},now});assert.equal(r.disabled,true);
  }
});
test('concurrent recovery claims one due intent and commits existing ledger result',async()=>{
  const D=fixture();let grants=0;
  const redeem=async(_D,actor,id,code)=>{grants++;assert.equal(actor.id,user.id);assert.equal(id,profile.id);assert.equal(code,intent.code);};
  const results=await Promise.all([1,2].map(()=>reconcileGoogleRegistrationReferrals(D,redeem,{env,now})));
  assert.equal(results.reduce((n,r)=>n+r.completed,0),1);assert.equal(grants,1);assert.equal(D.rows.google_registration_referrals[0].status,'completed');
});
test('recovery retains retry evidence, bounds retries, and holds unbound legacy intents',async()=>{
  const D=fixture(),row=D.rows.google_registration_referrals[0];let calls=0;
  const fail=async()=>{calls++;throw Error('private failure');};
  assert.equal((await reconcileGoogleRegistrationReferrals(D,fail,{env,now})).pending,1);assert.equal(row.attempts,1);assert.equal(row.lastError,'reconciliation_required');
  await reconcileGoogleRegistrationReferrals(D,fail,{env,now});assert.equal(calls,1);
  row.attempts=9;row.nextAttemptAt=now;
  assert.equal((await reconcileGoogleRegistrationReferrals(D,fail,{env,now})).review,1);assert.equal(row.status,'review_required');
  const legacy=fixture();delete legacy.rows.google_registration_referrals[0].profileRecordId;
  assert.equal((await reconcileGoogleRegistrationReferrals(legacy,()=>assert.fail('grant'),{env,now})).review,1);
});
test('replaced account or profile cannot inherit a pending referral or Google login',async()=>{
  for(const name of ['users','pro_profiles']){
    const D=fixture();D.rows[name][0]._id='replacement-doc';
    await assert.rejects(recoverGoogleRegistrationReferral(D,user.id,()=>assert.fail('grant')));
    if(name==='users')await assert.rejects(resolveLinkedGoogleAccount(D,identity,'pro'));
    assert.equal(D.rows.google_registration_referrals[0].status,'pending');
  }
});
test('unlink requires current password, a verified active account, and a transaction',async()=>{
  const comparePassword=async(p,h)=>p==='correct'&&h===user.password;
  for(const [s,patch] of [[null,{}],[session,{password:'wrong'}],[session,{password:'a'.repeat(73)}],[session,{actor:{...user,tokenVersion:1}}],[session,{actor:{...user,role:'admin'}}]]){
    const D=fixture();await assert.rejects(unlinkGoogleIdentity(D,s,{actor:user,password:'correct',comparePassword,...patch}));assert.equal(D.rows.google_auth_identities[0].status,'linked');
  }
  const D=fixture();assert.equal(await unlinkGoogleIdentity(D,session,{actor:user,password:'correct',comparePassword,now}),true);
  assert.equal(D.rows.users[0].tokenVersion,3);assert.equal(D.rows.google_auth_identities[0].status,'revoked');assert.equal(D.rows.google_auth_identities.length,1);
  await assert.rejects(resolveLinkedGoogleAccount(D,identity,'pro'));
  await assert.rejects(unlinkGoogleIdentity(D,session,{actor:user,password:'correct',comparePassword}));
});
test('held unlink endpoint and wrong origin do not access storage',async()=>{
  const getDb=()=>assert.fail('DB access');
  const req=new Request(env.APP_ORIGIN+'/api/auth/google/unlink',{method:'POST',headers:{origin:'https://evil.invalid','content-type':'application/json'},body:JSON.stringify({password:'fixture'})});
  assert.equal((await createGoogleUnlinkHandler({getDb,env:{...env,GOOGLE_OAUTH_UNLINK_APPROVED:'false'}})(req)).status,503);
  assert.equal((await createGoogleUnlinkHandler({getDb,env})(req)).status,403);
});
