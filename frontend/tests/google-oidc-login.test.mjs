import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,randomBytes} from 'node:crypto';
import {googleOidcConfig,createOidcChallenge,googleAuthorizationUrl,verifyGoogleIdToken,exchangeGoogleCode,GOOGLE_ISSUER} from '../lib/google-oidc.mjs';
import {createGoogleLoginState,consumeGoogleLoginState,readOAuthCookie,oauthCookie,reserveOAuthStart} from '../lib/google-oauth-state.mjs';
import {googleIdentityKey,resolveLinkedGoogleAccount} from '../lib/google-linked-account.mjs';
import {GOOGLE_AUTH_INDEXES,assertGoogleAuthIndexes} from '../lib/google-auth-schema.mjs';
import {createGoogleLoginHandlers} from '../lib/google-login-handlers.mjs';
import {createGoogleLinkHandlers} from '../lib/google-link-handlers.mjs';
const env={APP_ENV:'production',NODE_ENV:'production',APP_ORIGIN:'https://punchlistings.example.invalid',GOOGLE_OAUTH_MODE:'live',GOOGLE_OAUTH_LIVE_APPROVED:'true',GOOGLE_OAUTH_LOGIN_APPROVED:'true',GOOGLE_OAUTH_STORAGE_QUALIFIED:'true',GOOGLE_OAUTH_CLIENT_ID:'fixture.apps.googleusercontent.com',GOOGLE_OAUTH_CLIENT_SECRET:'synthetic-secret'};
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
const link={_id:googleIdentityKey(identity),issuer:identity.issuer,subject:identity.subject,userId:user.id,userRecordId:user._id,accountTokenVersion:0,status:'linked',revokedAt:null};
function fixture(overrides={}){
  const rows={users:[user],google_auth_identities:[link],client_profiles:[{id:'profile-1',userId:user.id}],pro_profiles:[],...overrides};
  const states=new Map(),limits=new Map();
  return {states,limits,rows,collection(name){
    if(name==='google_oauth_states')return {listIndexes:()=>({toArray:async()=>GOOGLE_AUTH_INDEXES[name]}),insertOne:async row=>{states.set(row._id,row);},findOneAndDelete:async q=>{const r=states.get(q._id);if(!r||Object.entries(q).some(([k,v])=>k==='expiresAt'?!(r[k]>v.$gt):r[k]!==v))return null;states.delete(q._id);return r;}};
    if(name==='google_oauth_start_limits')return {listIndexes:()=>({toArray:async()=>GOOGLE_AUTH_INDEXES[name]}),updateOne:async(q,update)=>{if(update.$setOnInsert){if(!limits.has(q._id))limits.set(q._id,0);return {modifiedCount:0};}const n=limits.get(q._id);if(n>=q.attempts.$lt)return {modifiedCount:0};limits.set(q._id,n+1);return {modifiedCount:1};}};
    return {findOne:async q=>rows[name].find(r=>Object.entries(q).every(([k,v])=>r[k]===v))||null,updateOne:async(q,u)=>{const r=rows[name].find(r=>Object.entries(q).every(([k,v])=>r[k]===v));if(!r)return {matchedCount:0};Object.assign(r,u.$set);return {matchedCount:1};},insertOne:async row=>{if(rows[name].some(r=>r._id===row._id||r.userId===row.userId))throw Object.assign(Error('duplicate'),{code:11000});rows[name].push(row);},listIndexes:()=>({toArray:async()=>GOOGLE_AUTH_INDEXES[name]||[]}),find:q=>({limit:n=>({toArray:async()=>rows[name].filter(r=>Object.entries(q).every(([k,v])=>r[k]===v)).slice(0,n)})})};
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

test('explicit account linking requires verified current account and password, consumes state once',async()=>{
  const existing={...user,verifiedEmail:true,password:'fixture-hash'};
  const D=fixture({users:[existing],google_auth_identities:[]});let calls=0;
  const linkEnv={...env,GOOGLE_OAUTH_LINK_APPROVED:'true'};
  const h=createGoogleLinkHandlers({getDb:async()=>D,getSessionUser:async()=>existing,comparePassword:async(p,h)=>p==='correct'&&h==='fixture-hash',env:linkEnv,exchange:async({purpose})=>{assert.equal(purpose,'link');calls++;return identity;}});
  const start=password=>h.start(new Request(env.APP_ORIGIN+'/api/auth/google/link/start',{method:'POST',headers:{origin:env.APP_ORIGIN,'content-type':'application/json'},body:JSON.stringify({password})}));
  assert.equal((await start('wrong')).status,401);
  const r=await start('correct');assert.equal(r.status,200);
  const url=new URL((await r.json()).authorizationUrl);assert.equal(url.searchParams.get('redirect_uri'),env.APP_ORIGIN+'/api/auth/google/link/callback');
  const cb=()=>new Request(env.APP_ORIGIN+'/api/auth/google/link/callback?state='+url.searchParams.get('state')+'&code=fixture',{headers:{cookie:r.headers.get('set-cookie').split(';')[0]}});
  const result=await h.callback(cb());assert.equal(result.headers.get('location'),env.APP_ORIGIN+'/client/dashboard?google=linked');assert.equal(D.rows.google_auth_identities.length,1);
  assert.deepEqual(await resolveLinkedGoogleAccount(D,identity,'client'),existing);
  assert.equal((await h.callback(cb())).headers.get('location'),env.APP_ORIGIN+'/auth/google/link/result');assert.equal(calls,1);
  D.rows.users[0]={...existing,tokenVersion:1};await assert.rejects(resolveLinkedGoogleAccount(D,identity,'client'));
});
test('linking rejects wrong Google email, stale session, and duplicate subject without replacing records',async()=>{
  const existing={...user,verifiedEmail:true,password:'fixture-hash'};
  const linkEnv={...env,GOOGLE_OAUTH_LINK_APPROVED:'true'};
  for(const kind of ['email','stale','duplicate']){
    const D=fixture({users:[existing],google_auth_identities:kind==='duplicate'?[{...link,userId:'other'}]:[]});let actor=existing;
    const h=createGoogleLinkHandlers({getDb:async()=>D,getSessionUser:async()=>actor,comparePassword:async()=>true,env:linkEnv,exchange:async()=>kind==='email'?{...identity,email:'other@example.invalid'}:identity});
    const start=await h.start(new Request(env.APP_ORIGIN+'/api/auth/google/link/start',{method:'POST',headers:{origin:env.APP_ORIGIN,'content-type':'application/json'},body:JSON.stringify({password:'fixture'})}));assert.equal(start.status,200);
    const state=new URL((await start.json()).authorizationUrl).searchParams.get('state');
    if(kind==='stale'){actor={...existing,tokenVersion:1};D.rows.users[0]=actor;}
    const response=await h.callback(new Request(env.APP_ORIGIN+'/api/auth/google/link/callback?state='+state+'&code=fixture',{headers:{cookie:start.headers.get('set-cookie').split(';')[0]}}));
    assert.equal(response.headers.get('location'),env.APP_ORIGIN+'/auth/google/link/result');assert.equal(D.rows.google_auth_identities.length,kind==='duplicate'?1:0);
    if(kind==='duplicate')assert.equal(D.rows.google_auth_identities[0].userId,'other');
  }
});

test('password-reset recovery renews only the same unrevoked identity after fresh reauthentication',async()=>{
  const existing={...user,verifiedEmail:true,password:'fixture-hash',tokenVersion:1};
  const D=fixture({users:[existing],google_auth_identities:[{...link}]});
  const h=createGoogleLinkHandlers({getDb:async()=>D,getSessionUser:async()=>existing,comparePassword:async()=>true,env:{...env,GOOGLE_OAUTH_LINK_APPROVED:'true'},exchange:async()=>identity});
  await assert.rejects(resolveLinkedGoogleAccount(D,identity,'client'));
  async function complete(){
    const start=await h.start(new Request(env.APP_ORIGIN+'/api/auth/google/link/start',{method:'POST',headers:{origin:env.APP_ORIGIN,'content-type':'application/json'},body:JSON.stringify({password:'fixture'})}));
    assert.equal(start.status,200);const state=new URL((await start.json()).authorizationUrl).searchParams.get('state');
    return h.callback(new Request(env.APP_ORIGIN+'/api/auth/google/link/callback?state='+state+'&code=fixture',{headers:{cookie:start.headers.get('set-cookie').split(';')[0]}}));
  }
  assert.equal((await complete()).headers.get('location'),env.APP_ORIGIN+'/client/dashboard?google=linked');
  assert.equal(D.rows.google_auth_identities.length,1);assert.equal(D.rows.google_auth_identities[0].accountTokenVersion,1);
  assert.deepEqual(await resolveLinkedGoogleAccount(D,identity,'client'),existing);
  D.rows.google_auth_identities[0].status='revoked';D.rows.google_auth_identities[0].revokedAt=Date.now();
  assert.equal((await complete()).headers.get('location'),env.APP_ORIGIN+'/auth/google/link/result');assert.equal(D.rows.google_auth_identities[0].status,'revoked');
});
