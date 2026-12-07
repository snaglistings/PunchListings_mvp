import test from 'node:test';
import assert from 'node:assert/strict';
import {GOOGLE_ISSUER} from '../lib/google-oidc.mjs';
import {POLICY_SLUGS,policyView} from '../lib/legal-policies.mjs';
import {googleRegistrationInput,registerGoogleAccount,recoverGoogleRegistrationReferral} from '../lib/google-registration.mjs';
import {createGoogleSignupHandlers} from '../lib/google-signup-handlers.mjs';
import {GOOGLE_AUTH_INDEXES} from '../lib/google-auth-schema.mjs';
const identity={issuer:GOOGLE_ISSUER,subject:'registration-fixture',email:'new@example.invalid',emailVerified:true};
const agreements=Object.fromEntries(POLICY_SLUGS.map(s=>[s,policyView(s).version]));
const client={role:'client',agreements,name:'Fixture Client'};
const pro={role:'pro',agreements,name:'Fixture Pro',businessName:'Fixture Company',zip:'30303',referralCode:'PRO-ABCDE'};
const passwordHash='$2b$10$synthetic-test-hash',location={lat:33.75,lng:-84.38};
const session={inTransaction:()=>true};
function fixture(){
  const rows=Object.fromEntries(['users','client_profiles','pro_profiles','google_auth_identities','google_registration_referrals','policy_versions','cms_pages','google_oauth_states','google_oauth_start_limits'].map(n=>[n,[]]));
  let fail=null;
  function match(r,q){return Object.entries(q).every(([k,v])=>v&&typeof v==='object'&&Object.hasOwn(v,'$in')?v.$in.includes(r[k]):v&&typeof v==='object'&&Object.hasOwn(v,'$regex')?new RegExp(v.$regex,v.$options).test(r[k]):v&&typeof v==='object'&&Object.hasOwn(v,'$gt')?r[k]>v.$gt:v&&typeof v==='object'&&Object.hasOwn(v,'$lt')?r[k]<v.$lt:r[k]===v);}
  const D={rows,failAt:n=>{fail=n;},collection(name){
    assert.ok(Object.hasOwn(rows,name),name);
    return {
      listIndexes:()=>({toArray:async()=>GOOGLE_AUTH_INDEXES[name]||[{name:'_id_',key:{_id:1}},{name:'unique',unique:true,key:{[name==='users'?'email':'userId']:1}}]}),
      find:q=>({toArray:async()=>rows[name].filter(r=>match(r,q)),limit:n=>({toArray:async()=>rows[name].filter(r=>match(r,q)).slice(0,n)})}),
      findOne:async q=>rows[name].find(r=>match(r,q))||null,
      findOneAndDelete:async q=>{const i=rows[name].findIndex(r=>match(r,q));return i<0?null:rows[name].splice(i,1)[0];},
      insertOne:async(row,opts)=>{if(name!=='google_oauth_states')assert.equal(opts.session,session);if(name===fail)throw Error('synthetic write failure');const doc={_id:row._id||'fixture-'+name+'-'+rows[name].length,...row};if(rows[name].some(r=>r._id===doc._id))throw Error('duplicate');rows[name].push(doc);return {insertedId:doc._id};},
      updateOne:async(q,u,opts)=>{if(name==='policy_versions')assert.equal(opts.session,session);let r=rows[name].find(r=>match(r,q));if(!r&&opts?.upsert){r={...q,...u.$setOnInsert};rows[name].push(r);return {modifiedCount:0};}if(!r)return {modifiedCount:0};if(u.$inc)for(const [k,v] of Object.entries(u.$inc))r[k]+=v;if(u.$set)Object.assign(r,u.$set);return {modifiedCount:1};}
    };
  }};
  async function transaction(_D,work){const before=structuredClone(rows);try{return await work(session);}catch(e){for(const name of Object.keys(rows))rows[name]=before[name];throw e;}}
  return {D,rows,transaction};
}
test('registration input rejects privilege, injected accounting fields and missing policies',()=>{
  for(const input of [{...client,role:'admin'},{...client,credits:1000},{...client,agreements:{}},{...client,referralCode:'PRO-ABCDE'},{...pro,zip:'bad'}])assert.throws(()=>googleRegistrationInput(input));
  assert.equal(googleRegistrationInput(pro).referralCode,'PRO-ABCDE');
});
test('homeowner transaction creates exact account, profile, consent and linked identity, without credits',async()=>{
  const {D,rows,transaction}=fixture();const user=await transaction(D,s=>registerGoogleAccount(D,s,{input:client,identity,passwordHash,location}));
  assert.equal(user.role,'client');assert.equal(user.verifiedEmail,false);assert.equal(user.policyAcceptanceHistory.length,3);
  assert.equal(rows.client_profiles[0].userId,user.id);assert.equal(rows.pro_profiles.length,0);assert.equal(rows.google_auth_identities[0].userRecordId,user._id);assert.equal(rows.policy_versions.length,3);assert.equal(rows.google_registration_referrals.length,0);
  await assert.rejects(transaction(D,s=>registerGoogleAccount(D,s,{input:client,identity,passwordHash,location})));assert.equal(rows.users.length,1);
});
test('professional transaction preserves 20 intro credits, referral recovery intent and no native verification promotion',async()=>{
  const {D,rows,transaction}=fixture();const user=await transaction(D,s=>registerGoogleAccount(D,s,{input:pro,identity,passwordHash,location}));
  assert.equal(rows.pro_profiles[0].credits,20);assert.equal(rows.pro_profiles[0].verifiedEmail,false);assert.equal(rows.google_registration_referrals[0].status,'pending');
  await assert.rejects(recoverGoogleRegistrationReferral(D,user.id,async()=>{throw Error('transient');}));assert.equal(rows.google_registration_referrals[0].status,'pending');
  let calls=0;const redeem=async(_D,actor,profileId,code)=>{calls++;assert.equal(actor.id,user.id);assert.equal(profileId,rows.pro_profiles[0].id);assert.equal(code,'PRO-ABCDE');};
  assert.equal(await recoverGoogleRegistrationReferral(D,user.id,redeem),true);assert.equal(await recoverGoogleRegistrationReferral(D,user.id,redeem),false);assert.equal(calls,1);
});
test('stale policies, email collision, no transaction and injected write failure do not create partial accounts',async()=>{
  for(const scenario of ['policy','email','write','no-session']){
    const {D,rows,transaction}=fixture();
    if(scenario==='email')rows.users.push({email:'NEW@EXAMPLE.INVALID'});
    if(scenario==='policy')rows.cms_pages.push({slug:'terms',title:'Updated terms',content:'Changed'});
    if(scenario==='write')D.failAt('google_auth_identities');
    const n=rows.users.length;
    await assert.rejects(scenario==='no-session'?registerGoogleAccount(D,null,{input:pro,identity,passwordHash,location}):transaction(D,s=>registerGoogleAccount(D,s,{input:pro,identity,passwordHash,location})));
    assert.equal(rows.users.length,n);assert.equal(rows.pro_profiles.length,0);assert.equal(rows.google_auth_identities.length,0);assert.equal(rows.google_registration_referrals.length,0);
  }
});
test('held signup cannot access DB; approved simulated callback consumes state and creates account once',async()=>{
  const {D,rows,transaction}=fixture();let issued=0,exchanged=0;
  const env={APP_ENV:'production',NODE_ENV:'production',APP_ORIGIN:'https://punchlistings.example.invalid',GOOGLE_OAUTH_MODE:'live',GOOGLE_OAUTH_LIVE_APPROVED:'true',GOOGLE_OAUTH_SIGNUP_APPROVED:'true',GOOGLE_OAUTH_LOGIN_APPROVED:'true',GOOGLE_OAUTH_STORAGE_QUALIFIED:'true',GOOGLE_OAUTH_REGISTRATION_QUALIFIED:'true',GOOGLE_OAUTH_CLIENT_ID:'fixture.apps.googleusercontent.com',GOOGLE_OAUTH_CLIENT_SECRET:'synthetic-secret'};
  const deps={getDb:async()=>D,getSessionUser:async()=>null,hashPassword:async p=>{assert.ok(p.length>=43);return passwordHash;},transaction,locationForZip:()=>location,redeem:async()=>{},issueCookies:()=>{issued++;return ['a=fixture','r=fixture'];},env,exchange:async({purpose})=>{assert.equal(purpose,'signup');exchanged++;return identity;}};
  const held=createGoogleSignupHandlers({...deps,getDb:()=>assert.fail('DB access'),env:{...env,GOOGLE_OAUTH_SIGNUP_APPROVED:'false'}});
  assert.equal((await held.start(new Request(env.APP_ORIGIN))).status,503);assert.equal((await held.callback(new Request(env.APP_ORIGIN))).status,503);
  const h=createGoogleSignupHandlers(deps),start=await h.start(new Request(env.APP_ORIGIN+'/api/auth/google/signup/start',{method:'POST',headers:{origin:env.APP_ORIGIN,'content-type':'application/json'},body:JSON.stringify(client)}));
  assert.equal(start.status,200);const url=new URL((await start.json()).authorizationUrl);assert.equal(url.searchParams.get('redirect_uri'),env.APP_ORIGIN+'/api/auth/google/signup/callback');
  const callback=()=>new Request(env.APP_ORIGIN+'/api/auth/google/signup/callback?state='+url.searchParams.get('state')+'&code=fixture',{headers:{cookie:start.headers.get('set-cookie').split(';')[0]}});
  assert.equal((await h.callback(callback())).headers.get('location'),env.APP_ORIGIN+'/auth/google/complete');assert.equal((await h.callback(callback())).headers.get('location'),env.APP_ORIGIN+'/auth/google/signup/result');assert.equal(rows.users.length,1);assert.equal(issued,1);assert.equal(exchanged,1);
});
