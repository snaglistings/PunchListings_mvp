import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createDisposableMockAssociationStore} from '../lib/google-oauth-mock-store.mjs';
import {createMockOAuthHarness,mockOAuthAllowed} from '../lib/google-oauth-mock.mjs';
import {verifiedBusinessAssociation,googleReviewsSourceLink} from '../lib/google-business-association.mjs';
const env={APP_ENV:'isolated',CONFIRM_ISOLATED_STAGING:'true',GOOGLE_OAUTH_MODE:'mock',GOOGLE_OAUTH_LIVE_APPROVED:'false'};
const policies={terms:'v1',privacy:'v1',guarantee:'v1'};
const browser=()=>randomBytes(32).toString('base64url');
function setup(associationStore){
  let time=1796644800000;
  const ctx={browserBinding:browser()},pro={browserBinding:browser(),actor:{role:'pro',status:'active',userId:'user-1',profileId:'pro-1',tokenVersion:1}};
  const h=createMockOAuthHarness({env:{...env},now:()=>time,policies,associationStore});
  function flow(purpose='signup',role='client',context=ctx,patch={}){
    const request=h.start({purpose,role,context,agreements:policies,placeId:'place-1'});
    const fixture={iss:'mock-google.invalid',aud:'punchlistings-mock',sub:'subject-1',nonce:request.nonce,exp:time+120000,scope:request.scope,email:'person@example.invalid',email_verified:true,locations:[{placeId:'place-1',verified:true,role:'OWNER',name:'locations/123'}],...patch};
    return {...h.authorize(request,fixture),context,purpose,role};
  }
  return {h,ctx,pro,flow,advance:ms=>{time+=ms;}};
}
test('mock is isolated only, and rejects actual credentials and live approval',()=>{
  assert.equal(mockOAuthAllowed(env),true);
  for(const patch of [{APP_ENV:'production'},{APP_ENV:'staging'},{GOOGLE_OAUTH_MODE:'live'},{GOOGLE_OAUTH_LIVE_APPROVED:'true'},{GOOGLE_CLIENT_SECRET:'fixture'},{GOOGLE_PLACES_API_KEY:'fixture'},{CONFIRM_ISOLATED_STAGING:'false'}])
    assert.throws(()=>createMockOAuthHarness({env:{...env,...patch},policies}),/OAUTH_MOCK_REJECTED/);
});
test('random state, nonce, challenge; registration consent and role restrictions',()=>{
  const {h,ctx}=setup();
  const start=()=>h.start({purpose:'signup',role:'client',context:ctx,agreements:policies});
  const a=start(),b=start();
  for(const key of ['state','nonce','challenge']){assert.match(a[key],/^[A-Za-z0-9_-]{43}$/);assert.notEqual(a[key],b[key]);}
  assert.equal(a.scope,'openid email profile');
  for(const args of [{role:'admin',agreements:policies},{role:'client',agreements:{}},{role:'client',agreements:{...policies,terms:'stale'}}])
    assert.throws(()=>h.start({purpose:'signup',context:ctx,...args}),/OAUTH_MOCK_REJECTED/);
});
test('state is browser-, purpose- and role-bound; cannot be replayed',()=>{
  const {h,flow}=setup();const cb=flow();
  for(const patch of [{context:{browserBinding:browser()}},{purpose:'login'},{role:'pro'},{state:browser()}])assert.throws(()=>h.callback({...cb,...patch}),/OAUTH_MOCK_REJECTED/);
  const r=h.callback(cb);assert.equal(r.mocked,true);assert.equal(r.realSessionIssued,false);
  assert.throws(()=>h.callback(cb),/OAUTH_MOCK_REJECTED/);
});
test('expired code/state, wrong nonce/audience/issuer and failed exchanges reject',()=>{
  for(const patch of [{nonce:browser()},{aud:'wrong'},{iss:'https://accounts.google.com'},{email_verified:false},{scope:'wrong'}]){
    const {h,flow}=setup();const cb=flow('signup','client',undefined,patch);
    assert.throws(()=>h.callback(cb),/OAUTH_MOCK_REJECTED/);assert.throws(()=>h.callback(cb),/OAUTH_MOCK_REJECTED/);
  }
  for(const delta of [61000,301000]){const {h,flow,advance}=setup();const cb=flow();advance(delta);assert.throws(()=>h.callback(cb),/OAUTH_MOCK_REJECTED/);}
});
test('PKCE challenge, nonce and code swap rejection',()=>{
  const {h,ctx,flow}=setup();
  const request=h.start({purpose:'login',role:'client',context:ctx});
  assert.throws(()=>h.authorize({...request,challenge:browser()},{}),/OAUTH_MOCK_REJECTED/);
  const a=flow(),b=flow();
  assert.throws(()=>h.callback({...a,code:b.code}),/OAUTH_MOCK_REJECTED/);
  assert.throws(()=>h.callback(a),/OAUTH_MOCK_REJECTED/);
});
test('synthetic sign-up then sign-in matches stable subject, never email alone',()=>{
  const {h,flow}=setup();const account=h.callback(flow()).account;
  assert.equal(account.synthetic,true);assert.deepEqual(account.agreements,policies);
  const signed=h.callback(flow('login'));assert.equal(signed.account.id,account.id);assert.equal(signed.realSessionIssued,false);
  for(const [purpose,role,patch] of [['login','client',{sub:'other'}],['signup','client',{sub:'other'}],['login','pro',{}],['login','client',{email:'other@example.invalid'}]])
    assert.throws(()=>h.callback(flow(purpose,role,undefined,patch)),/OAUTH_MOCK_REJECTED/);
});
test('business callback requires same authenticated professional and actual mock owner grant',()=>{
  const {h,pro,flow}=setup();const cb=flow('business','pro',pro);
  for(const actor of [{...pro.actor,userId:'other'},{...pro.actor,profileId:'other'},{...pro.actor,tokenVersion:2},{...pro.actor,status:'suspended'}])
    assert.throws(()=>h.callback({...cb,context:{...pro,actor}}),/OAUTH_MOCK_REJECTED/);
  const r=h.callback(cb);assert.equal(r.association.source,'mock-google-business-profile-oauth');assert.equal(r.association.status,'synthetic-verified');
  assert.deepEqual(h.readAssociation(pro),r.association);
  assert.equal(verifiedBusinessAssociation(r.association,{userId:'user-1',profileId:'pro-1',placeId:'place-1'}),null);
  assert.equal(googleReviewsSourceLink(r.association,{userId:'user-1',profileId:'pro-1',placeId:'place-1'}),null);
});
test('unverified, manager-only, mismatched and ambiguous locations are denied',()=>{
  for(const locations of [[{placeId:'place-1',verified:false,role:'OWNER',name:'locations/1'}],[{placeId:'place-1',verified:true,role:'MANAGER',name:'locations/1'}],[{placeId:'other',verified:true,role:'OWNER',name:'locations/1'}],[{placeId:'place-1',verified:true,role:'OWNER',name:'locations/1'},{placeId:'place-1',verified:true,role:'OWNER',name:'locations/2'}]]){
    const {h,pro,flow}=setup();assert.throws(()=>h.callback(flow('business','pro',pro,{locations})),/OAUTH_MOCK_REJECTED/);
  }
});
test('association revocation and expiry prevent subsequent reads',()=>{
  const {h,pro,flow,advance}=setup();h.callback(flow('business','pro',pro));
  assert.throws(()=>h.revokeAssociation({...pro,actor:{...pro.actor,userId:'other'}}),/OAUTH_MOCK_REJECTED/);
  assert.equal(h.revokeAssociation(pro),true);assert.equal(h.readAssociation(pro),null);
  h.callback(flow('business','pro',pro));advance(86400001);assert.equal(h.readAssociation(pro),null);
});

test('stale business callbacks cannot overwrite newer associations or undo revocation',()=>{
  const {h,pro,flow}=setup();
  const first=flow('business','pro',pro),second=flow('business','pro',pro);
  h.callback(first);assert.throws(()=>h.callback(second),/OAUTH_MOCK_REJECTED/);
  const pending=flow('business','pro',pro);h.revokeAssociation(pro);
  assert.throws(()=>h.callback(pending),/OAUTH_MOCK_REJECTED/);
  assert.equal(h.readAssociation(pro),null);
});

test('synthetic association and revocation persist across harness recreation in a disposable file',()=>{
  assert.throws(()=>createDisposableMockAssociationStore({...env,APP_ENV:'production'}),/MOAUTH_STORAGE_DISABLED/);
  const store=createDisposableMockAssociationStore(env);
  try{
    const {h,pro,flow}=setup(store);
    const association=h.callback(flow('business','pro',pro)).association;
    const recreated=createMockOAuthHarness({env,policies,associationStore:store,now:()=>1796644800001});
    assert.deepEqual(recreated.readAssociation(pro),association);
    assert.equal(recreated.revokeAssociation(pro),true);
    assert.equal(h.readAssociation(pro),null);
    assert.equal(store.get(pro.actor.profileId).status,'revoked');
    assert.throws(()=>store.set(pro.actor.profileId,{...association,source:'google-business-profile-oauth',status:'verified'}),/MOAUTH_STORAGE_INVALID/);
  }finally{store.dispose();}
  assert.throws(()=>store.get('pro-1'),/MOAUTH_STORAGE_DISABLED/);
});
