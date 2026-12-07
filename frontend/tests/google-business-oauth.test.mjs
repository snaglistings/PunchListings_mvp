import test from 'node:test';
import assert from 'node:assert/strict';
import {BUSINESS_SCOPE,googleBusinessConfig,verifyGoogleBusinessOwnership,googleBusinessAuthorizationUrl} from '../lib/google-business-provider.mjs';
import {createBusinessOAuthHandlers} from '../lib/google-business-oauth-handlers.mjs';
import {createOidcChallenge} from '../lib/google-oidc.mjs';
import {GOOGLE_AUTH_INDEXES} from '../lib/google-auth-schema.mjs';
import {revokeGoogleBusinessAssociation} from '../lib/google-business-repository.mjs';
const env={APP_ENV:'production',NODE_ENV:'production',APP_ORIGIN:'https://example.invalid',GOOGLE_BUSINESS_STORAGE_QUALIFIED:'true',GOOGLE_BUSINESS_OAUTH_LIVE_APPROVED:'true',GOOGLE_BUSINESS_CONNECT_APPROVED:'true',GOOGLE_BUSINESS_CLIENT_ID:'business.apps.googleusercontent.com',GOOGLE_BUSINESS_CLIENT_SECRET:'fixture-business-secret',GOOGLE_OAUTH_CLIENT_ID:'login.apps.googleusercontent.com',GOOGLE_OAUTH_CLIENT_SECRET:'fixture-login-secret'};
const actor={_id:'owner-doc',id:'owner-1',role:'pro',email:'owner@example.invalid',status:'active',tokenVersion:2};
const profile={_id:'profile-doc',id:'profile-1',userId:actor.id};
const account={name:'accounts/123',type:'PERSONAL',role:'OWNER'};
const location={name:'locations/456',metadata:{placeId:'place-1'}};
const grant={source:'google-business-profile-api',placeId:'place-1',locationName:location.name,role:'OWNER',verified:true};
function transport({token,accounts,locations,verification}={}){
  const calls=[];
  const responses=[token??{access_token:'fixture-token',token_type:'Bearer',scope:BUSINESS_SCOPE},accounts??{accounts:[account]},locations??{locations:[location]},verification??{hasVoiceOfMerchant:true,hasBusinessAuthority:true}];
  return {calls,fetchImpl:async(url,opts)=>{calls.push(url);assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');if(calls.length===1)assert.equal(opts.body.get('client_id'),env.GOOGLE_BUSINESS_CLIENT_ID);else assert.equal(opts.headers.Authorization,'Bearer fixture-token');return Response.json(responses[calls.length-1]);}};
}
test('separate business authorization client, fixed callback and scope; held never dispatches',async()=>{
  assert.equal(googleBusinessConfig({...env,GOOGLE_BUSINESS_CONNECT_APPROVED:'false'}),null);
  assert.throws(()=>googleBusinessConfig({...env,GOOGLE_BUSINESS_CLIENT_ID:env.GOOGLE_OAUTH_CLIENT_ID}));
  const u=new URL(googleBusinessAuthorizationUrl(googleBusinessConfig(env),createOidcChallenge()));
  assert.equal(u.searchParams.get('scope'),BUSINESS_SCOPE);assert.equal(u.searchParams.get('redirect_uri'),env.APP_ORIGIN+'/api/auth/google/business/callback');assert.equal(u.searchParams.get('code_challenge_method'),'S256');assert.ok(!u.href.includes(env.GOOGLE_BUSINESS_CLIENT_SECRET));
  await assert.rejects(verifyGoogleBusinessOwnership({code:'fixture',verifier:createOidcChallenge().verifier,placeId:'place-1',env:{...env,APP_ENV:'staging'},fetchImpl:()=>assert.fail('provider dispatch')}));
});
test('actual adapter uses documented fixed endpoints and returns minimal direct-owner proof',async()=>{
  const {calls,fetchImpl}=transport();
  assert.deepEqual(await verifyGoogleBusinessOwnership({code:'fixture',verifier:createOidcChallenge().verifier,placeId:'place-1',env,fetchImpl}),grant);
  assert.deepEqual(calls,['https://oauth2.googleapis.com/token','https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20','https://mybusinessbusinessinformation.googleapis.com/v1/accounts/123/locations?pageSize=100&readMask=name%2Cmetadata','https://mybusinessverifications.googleapis.com/v1/locations/456/VoiceOfMerchantState']);
});
test('provider denies manager/group access, ambiguous/missing location and missing verification or scope',async()=>{
  for(const patch of [{accounts:{accounts:[{...account,role:'MANAGER'}]}},{accounts:{accounts:[{...account,type:'LOCATION_GROUP'}]}},{locations:{locations:[location,location]}},{locations:{locations:[{...location,metadata:{placeId:'other'}}]}},{verification:{hasVoiceOfMerchant:true,hasBusinessAuthority:false}},{token:{access_token:'fixture-token',token_type:'Bearer',scope:'openid'}}]){
    const {fetchImpl}=transport(patch);await assert.rejects(verifyGoogleBusinessOwnership({code:'fixture',verifier:createOidcChallenge().verifier,placeId:'place-1',env,fetchImpl}));
  }
});
function fixture(){
  const rows={users:[actor],pro_profiles:[profile],google_business_associations:[]};const states=new Map(),limits=new Map();
  const match=(r,q)=>Object.entries(q).every(([k,v])=>k==='expiresAt'?r[k]>v.$gt:r[k]===v);
  return {rows,states,collection(name){
    if(name==='google_oauth_states')return {listIndexes:()=>({toArray:async()=>GOOGLE_AUTH_INDEXES[name]}),insertOne:async r=>states.set(r._id,r),findOneAndDelete:async q=>{const r=states.get(q._id);if(!r||!match(r,q))return null;states.delete(q._id);return r;}};
    if(name==='google_oauth_start_limits')return {listIndexes:()=>({toArray:async()=>GOOGLE_AUTH_INDEXES[name]}),updateOne:async(q,u)=>{if(u.$setOnInsert){if(!limits.has(q._id))limits.set(q._id,0);return {modifiedCount:0};}if(limits.get(q._id)>=q.attempts.$lt)return {modifiedCount:0};limits.set(q._id,limits.get(q._id)+1);return {modifiedCount:1};}};
    return {listIndexes:()=>({toArray:async()=>GOOGLE_AUTH_INDEXES[name]||[{key:{profileId:1},unique:true}]}),find:q=>({limit:n=>({toArray:async()=>rows[name].filter(r=>match(r,q)).slice(0,n).map(r=>({...r}))})}),insertOne:async r=>{if(rows[name].some(x=>x._id===r._id||x.profileId===r.profileId))throw Error('duplicate');rows[name].push({...r});},updateOne:async(q,u)=>{const r=rows[name].find(x=>match(x,q));if(!r)return {matchedCount:0};Object.assign(r,u.$set);return {matchedCount:1};}};
  }};
}
const startRequest=(origin=env.APP_ORIGIN,profileId=profile.id)=>new Request(env.APP_ORIGIN+'/api/auth/google/business/start',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({profileId,placeId:'place-1',publicDisplayApproved:true})});
async function callbackRequest(r){const state=new URL((await r.json()).authorizationUrl).searchParams.get('state'),cookie=r.headers.get('set-cookie').split(';')[0];return ()=>new Request(env.APP_ORIGIN+'/api/auth/google/business/callback?state='+state+'&code=fixture',{headers:{cookie}});}
test('business callback binds owner/browser and consumes state once; no login session created',async()=>{
  const D=fixture();let active=actor,calls=0;
  const h=createBusinessOAuthHandlers({getDb:async()=>D,getSessionUser:async()=>active,env,verify:async()=>{calls++;return grant;}});
  const held=createBusinessOAuthHandlers({getDb:()=>assert.fail('DB access'),env:{...env,GOOGLE_BUSINESS_CONNECT_APPROVED:'false'}});
  assert.equal((await held.start(startRequest())).status,503);assert.equal((await h.start(startRequest('https://evil.invalid'))).status,403);
  const r=await h.start(startRequest());assert.equal(r.status,200);const cb=await callbackRequest(r);
  active={...actor,role:'client'};assert.match((await h.callback(cb())).headers.get('location'),/unavailable$/);assert.equal(calls,0);
  active=actor;assert.match((await h.callback(cb())).headers.get('location'),/connected$/);assert.equal(calls,1);assert.equal(D.rows.google_business_associations.length,1);
  assert.match((await h.callback(cb())).headers.get('location'),/unavailable$/);assert.equal(calls,1);
});
test('revoked association cannot be restored by a pending business callback',async()=>{
  const D=fixture();let calls=0;
  const h=createBusinessOAuthHandlers({getDb:async()=>D,getSessionUser:async()=>actor,env,verify:async()=>{calls++;return grant;}});
  const first=await callbackRequest(await h.start(startRequest()));assert.match((await h.callback(first())).headers.get('location'),/connected$/);
  const pending=await callbackRequest(await h.start(startRequest()));await revokeGoogleBusinessAssociation(D,{actor,profileId:profile.id,env});
  assert.match((await h.callback(pending())).headers.get('location'),/unavailable$/);assert.equal(calls,1);assert.equal(D.rows.google_business_associations[0].status,'revoked');
});
