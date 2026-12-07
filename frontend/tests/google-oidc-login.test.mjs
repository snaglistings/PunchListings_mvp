import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,randomBytes} from 'node:crypto';
import {googleOidcConfig,createOidcChallenge,googleAuthorizationUrl,verifyGoogleIdToken,exchangeGoogleCode,GOOGLE_ISSUER} from '../lib/google-oidc.mjs';
import {createGoogleLoginState,consumeGoogleLoginState,readOAuthCookie,oauthCookie,reserveOAuthStart} from '../lib/google-oauth-state.mjs';
import {googleIdentityKey,resolveLinkedGoogleAccount} from '../lib/google-linked-account.mjs';
import {GOOGLE_AUTH_INDEXES,assertGoogleAuthIndexes} from '../lib/google-auth-schema.mjs';
import {createGoogleLoginHandlers} from '../lib/google-login-handlers.mjs';
const env={APP_ENV:'production',APP_ORIGIN:'https://punchlistings.example.invalid',GOOGLE_OAUTH_MODE:'live',GOOGLE_OAUTH_LIVE_APPROVED:'true',GOOGLE_OAUTH_LOGIN_APPROVED:'true',GOOGLE_OAUTH_STORAGE_QUALIFIED:'true',GOOGLE_OAUTH_CLIENT_ID:'fixture.apps.googleusercontent.com',GOOGLE_OAUTH_CLIENT_SECRET:'synthetic-secret'};
const clientId=env.GOOGLE_OAUTH_CLIENT_ID;
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture',alg:'RS256',use:'sig'};
const nonce=createOidcChallenge().nonce,now=Math.floor(Date.now()/1000);
const claims={iss:GOOGLE_ISSUER,aud:clientId,sub:'subject-1',email:'person@example.invalid',email_verified:true,nonce,iat:now-1,exp:now+300};
const enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
function jwt(patch={},header={}){const input=enc({alg:'RS256',kid:'fixture',...header})+'.'+enc({...claims,...patch});return input+'.'+sign('RSA-SHA256',Buffer.from(input),privateKey).toString('base64url');}
const options={keys:[jwk],clientId,nonce,now};
const identity={issuer:GOOGLE_ISSUER,subject:'subject-1',email:'person@example.invalid',emailVerified:true};
const user={_id:'user-doc',id:'user-1',email:identity.email,role:'client',status:'active',tokenVersion:0};
const link={_id:googleIdentityKey(identity),issuer:identity.issuer,subject:identity.subject,userId:user.id,status:'linked',revokedAt:null};
function fixture(overrides={}){
  const rows={users:[user],google_auth_identities:[link],client_profiles:[{id:'profile-1',userId:user.id}],pro_profiles:[],...overrides};
  const states=new Map(),limits=new Map();
  return {states,limits,collection(name){
    if(name==='google_oauth_states')return {listIndexes:()=>({toArray:async()=>GOOGLE_AUTH_INDEXES[name]}),insertOne:async row=>{states.set(row._id,row);},findOneAndDelete:async q=>{const r=states.get(q._id);if(!r||r.browserHash!==q.browserHash||r.purpose!==q.purpose||!(r.expiresAt>q.expiresAt.$gt))return null;states.delete(q._id);return r;}};
    if(name==='google_oauth_start_limits')return {listIndexes:()=>({toArray:async()=>GOOGLE_AUTH_INDEXES[name]}),updateOne:async(q,update)=>{if(update.$setOnInsert){if(!limits.has(q._id))limits.set(q._id,0);return {modifiedCount:0};}const n=limits.get(q._id);if(n>=q.attempts.$lt)return {modifiedCount:0};limits.set(q._id,n+1);return {modifiedCount:1};}};
    return {listIndexes:()=>({toArray:async()=>GOOGLE_AUTH_INDEXES[name]||[]}),find:q=>({limit:n=>({toArray:async()=>rows[name].filter(r=>Object.entries(q).every(([k,v])=>r[k]===v)).slice(0,n)})})};
  }};
}
test('live adapter denies unapproved environments and fixes OAuth endpoints and scopes',()=>{
  for(const patch of [{APP_ENV:'isolated'},{GOOGLE_OAUTH_MODE:'mock'},{GOOGLE_OAUTH_LIVE_APPROVED:'false'}])assert.equal(googleOidcConfig({...env,...patch}),null);
  assert.throws(()=>googleOidcConfig({...env,APP_ORIGIN:'http://example.invalid'}));
  const u=new URL(googleAuthorizationUrl(googleOidcConfig(env),createOidcChallenge()));
  assert.equal(u.origin,GOOGLE_ISSUER);assert.equal(u.searchParams.get('scope'),'openid email profile');assert.equal(u.searchParams.get('code_challenge_method'),'S256');assert.equal(u.searchParams.get('redirect_uri'),env.APP_ORIGIN+'/api/auth/google/callback');assert.ok(!u.href.includes(env.GOOGLE_OAUTH_CLIENT_SECRET));
});
test('actual RSA signature and strict claims verified; legacy issuer normalized',()=>{
  assert.deepEqual(verifyGoogleIdToken(jwt(),options),identity);
  assert.deepEqual(verifyGoogleIdToken(jwt({iss:'accounts.google.com'}),options),identity);
  const p=jwt().split('.');p[1]=enc({...claims,sub:'tampered'});assert.throws(()=>verifyGoogleIdToken(p.join('.'),options));
  for(const patch of [{iss:'https://evil.invalid'},{aud:'other'},{azp:'other'},{nonce:randomBytes(32).toString('base64url')},{exp:now},{iat:now-601},{email_verified:false},{sub:''}])assert.throws(()=>verifyGoogleIdToken(jwt(patch),options));
  for(const header of [{alg:'none'},{kid:'unknown'},{jku:'https://evil.invalid/jwks'},{crit:['x']}])assert.throws(()=>verifyGoogleIdToken(jwt({},header),options));
  assert.throws(()=>verifyGoogleIdToken(jwt(),{...options,keys:[jwk,jwk]}));
});
test('code exchange uses fixed endpoints and does not expose token or credentials',async()=>{
  const calls=[];const verifier=createOidcChallenge().verifier;
  const r=await exchangeGoogleCode({env,code:'fixture-code',nonce,verifier,fetchImpl:async(url,opts)=>{calls.push(url);assert.equal(opts.redirect,'error');if(calls.length===1){assert.equal(opts.body.get('code_verifier'),verifier);return Response.json({id_token:jwt(),access_token:'discarded'});}return Response.json({keys:[jwk]});}});
  assert.deepEqual(r,identity);assert.deepEqual(calls,['https://oauth2.googleapis.com/token','https://www.googleapis.com/oauth2/v3/certs']);
  await assert.rejects(exchangeGoogleCode({env:{...env,GOOGLE_OAUTH_LIVE_APPROVED:'false'},code:'fixture',nonce,verifier,fetchImpl:()=>assert.fail('provider dispatch')}));
});
test('durable state query rejects wrong browser, expiry and simultaneous replay',async()=>{
  const D=fixture();const a=await createGoogleLoginState(D,{role:'client',now:1000});
  await assert.rejects(consumeGoogleLoginState(D,{state:a.state,browserBinding:createOidcChallenge().browserBinding,now:1001}));
  const results=await Promise.allSettled([1,2].map(()=>consumeGoogleLoginState(D,{state:a.state,browserBinding:a.browserBinding,now:1001})));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const b=await createGoogleLoginState(D,{role:'pro',now:1000});await assert.rejects(consumeGoogleLoginState(D,{state:b.state,browserBinding:b.browserBinding,now:301000}));
  assert.equal(readOAuthCookie({headers:new Headers({cookie:oauthCookie(b.browserBinding).split(';')[0]})}),b.browserBinding);
});
test('global quota and storage index prerequisites fail closed',async()=>{
  const D=fixture();await assertGoogleAuthIndexes(D);
  await assert.rejects(assertGoogleAuthIndexes({collection:()=>({listIndexes:()=>({toArray:async()=>[]})})}));
  const results=await Promise.all(Array.from({length:40},()=>reserveOAuthStart(D,1000)));assert.equal(results.filter(Boolean).length,30);
});
test('linked account resolves stable issuer/subject only and denies suspended or ambiguous accounts',async()=>{
  assert.deepEqual(await resolveLinkedGoogleAccount(fixture(),identity,'client'),user);
  for(const data of [{google_auth_identities:[]},{google_auth_identities:[{...link,revokedAt:1}]},{users:[{...user,status:'suspended'}]},{users:[user,{...user,_id:'duplicate'}]},{client_profiles:[]},{google_auth_identities:[link,{...link,_id:'other'}]}])await assert.rejects(resolveLinkedGoogleAccount(fixture(data),identity,'client'));
  await assert.rejects(resolveLinkedGoogleAccount(fixture(),{...identity,subject:'other'},'client'));await assert.rejects(resolveLinkedGoogleAccount(fixture(),identity,'admin'));
});
test('held endpoints never read database or issue cookies; same-origin and replay checks precede exchange',async()=>{
  const D=fixture();let exchanges=0,issued=0;
  const opts={getDb:async()=>D,getSessionUser:async()=>null,issueCookies:()=>{issued++;return ['access=fixture','refresh=fixture'];},exchange:async()=>{exchanges++;return identity;},env};
  const held=createGoogleLoginHandlers({...opts,env:{...env,GOOGLE_OAUTH_LOGIN_APPROVED:'false'},getDb:()=>assert.fail('database access')});
  assert.equal((await held.start(new Request(env.APP_ORIGIN))).status,503);assert.equal((await held.callback(new Request(env.APP_ORIGIN))).status,503);
  const h=createGoogleLoginHandlers(opts);
  const start=origin=>h.start(new Request(env.APP_ORIGIN+'/api/auth/google/start',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({role:'client'})}));
  assert.equal((await start('https://evil.invalid')).status,403);
  const r=await start(env.APP_ORIGIN);assert.equal(r.status,200);
  const state=new URL((await r.json()).authorizationUrl).searchParams.get('state');const cookie=r.headers.get('set-cookie').split(';')[0];
  const cb=()=>new Request(env.APP_ORIGIN+'/api/auth/google/callback?state='+state+'&code=fixture',{headers:{cookie}});
  const success=await h.callback(cb());assert.equal(success.headers.get('location'),env.APP_ORIGIN+'/auth/google/complete');assert.equal(issued,1);
  const replay=await h.callback(cb());assert.equal(replay.headers.get('location'),env.APP_ORIGIN+'/login?google=unavailable');assert.equal(exchanges,1);assert.equal(issued,1);
});
