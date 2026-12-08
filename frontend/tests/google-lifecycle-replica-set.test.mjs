import {STAGING_COLLECTION_SPECS} from '../lib/staging-schema.mjs';
// Real disposable MongoDB + actual OAuth handlers and JWT; injected Google exchange only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {GOOGLE_AUTH_INDEXES} from '../lib/google-auth-schema.mjs';
import {GOOGLE_ISSUER} from '../lib/google-oidc.mjs';
import {POLICY_SLUGS,policyView} from '../lib/legal-policies.mjs';
import {createGoogleSignupHandlers} from '../lib/google-signup-handlers.mjs';
import {createGoogleLoginHandlers} from '../lib/google-login-handlers.mjs';
import {createGoogleLinkHandlers} from '../lib/google-link-handlers.mjs';
import {createGoogleUnlinkHandler} from '../lib/google-unlink.mjs';
import {googleIdentityKey,resolveLinkedGoogleAccount} from '../lib/google-linked-account.mjs';
import {reconcileGoogleRegistrationReferrals} from '../lib/google-referral-recovery.mjs';
import {redeemReferral} from '../lib/referral-ledger.mjs';
import {uniqueIdentity} from '../lib/document-workflow.mjs';
import {validSessionRecord,validSessionVersion} from '../lib/session-record-binding.mjs';
const uri='mongodb://127.0.0.1:27097/?directConnection=true&replicaSet=pl_disposable';
const enabled=process.env.GOOGLE_AUTH_DISPOSABLE_MONGO==='true';
const origin='https://example.invalid';
const env={APP_ENV:'production',NODE_ENV:'production',NEXT_RUNTIME:'nodejs',APP_ORIGIN:origin,GOOGLE_OAUTH_MODE:'live',GOOGLE_OAUTH_LIVE_APPROVED:'true',GOOGLE_OAUTH_LOGIN_APPROVED:'true',GOOGLE_OAUTH_SIGNUP_APPROVED:'true',GOOGLE_OAUTH_STORAGE_QUALIFIED:'true',GOOGLE_OAUTH_REGISTRATION_QUALIFIED:'true',GOOGLE_OAUTH_LINK_APPROVED:'true',GOOGLE_OAUTH_UNLINK_APPROVED:'true',GOOGLE_OAUTH_REFERRAL_RECOVERY_APPROVED:'true',GOOGLE_OAUTH_CLIENT_ID:'fixture.apps.googleusercontent.com',GOOGLE_OAUTH_CLIENT_SECRET:'synthetic-fixture-only'};
const agreements=Object.fromEntries(POLICY_SLUGS.map(s=>[s,policyView(s).version]));
const identity=(subject,email)=>({issuer:GOOGLE_ISSUER,subject,email,emailVerified:true});
const post=(path,body,cookie='')=>new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json',cookie},body:JSON.stringify(body)});
const cookiePairs=r=>r.headers.getSetCookie().map(c=>c.split(';')[0]);
const callback=(r,authUrl,path,session='')=>new Request(origin+path+'?state='+new URL(authUrl).searchParams.get('state')+'&code=synthetic',{headers:{cookie:[session,...cookiePairs(r)].filter(Boolean).join('; ')}});
async function refreshHandler(D,jwt){
  const context=vm.createContext({Response});
  const deps={'@/lib/api-helpers':{db:async()=>D},'@/lib/document-workflow.mjs':{uniqueIdentity},
    '@/lib/session-record-binding.mjs':{validSessionRecord,validSessionVersion},
    '@/lib/jwt':{verifyToken:jwt.verifyToken,signAccessToken:jwt.signAccessToken,buildAuthCookies:jwt.buildAuthCookies},
    'next/server':{NextResponse:{json:(body,opts)=>Response.json(body,opts)}}};
  const m=new vm.SourceTextModule(await readFile(new URL('../app/api/auth/refresh/route.js',import.meta.url),'utf8'),{context});
  await m.link(s=>{const d=deps[s];assert.ok(d,s);return new vm.SyntheticModule(Object.keys(d),function(){for(const [k,v] of Object.entries(d))this.setExport(k,v);},{context});});
  await m.evaluate();return m.namespace.POST;
}
test('real replica set: OAuth callbacks, signed sessions, referral ledger, link/unlink and replacement denial',{
  skip:enabled?false:'explicit dedicated disposable replica set required',timeout:120000
},async()=>{
  assert.equal(process.env.GOOGLE_AUTH_TEST_MONGO_URI,uri);
  for(const key of ['MONGO_URL','DB_NAME','JWT_SECRET','GOOGLE_OAUTH_CLIENT_SECRET','GOOGLE_BUSINESS_CLIENT_SECRET','GOOGLE_PLACES_API_KEY','GROQ_API_KEY','STRIPE_API_KEY','STRIPE_SECRET_KEY','RESEND_API_KEY','TWILIO_AUTH_TOKEN'])assert.ok(!process.env[key],key+' must be absent');
  const {MongoClient,ObjectId}=await import('mongodb');
  const bcrypt=(await import('bcryptjs')).default;
  // Fixture secret is process-local; it is neither logged nor used by an app server.
  const previousNodeEnv=process.env.NODE_ENV,previousFetch=globalThis.fetch;
  process.env.JWT_SECRET=randomBytes(32).toString('hex');process.env.NODE_ENV='production';
  globalThis.fetch=async()=>assert.fail('unexpected external network dispatch');
  const jwt=await import('../lib/jwt.js');
  const client=new MongoClient(uri,{serverSelectionTimeoutMS:5000,connectTimeoutMS:5000});
  const D=client.db('google_lifecycle_disposable_'+randomUUID().replaceAll('-',''));
  let owned=false;
  try{
    await client.connect();const hello=await client.db('admin').command({hello:1});
    assert.equal(hello.setName,'pl_disposable');assert.equal(hello.isWritablePrimary,true);
    assert.deepEqual(hello.hosts,['127.0.0.1:27097']);
    assert.equal((await D.listCollections().toArray()).length,0);
    const createSecurity=async n=>{const spec=STAGING_COLLECTION_SPECS[n];assert.equal(spec.validationLevel,'strict');await D.createCollection(n,{validator:spec.validator,validationLevel:spec.validationLevel,validationAction:'error'});for(const index of spec.indexes)await D.collection(n).createIndex(index.key,index.options);};
    await createSecurity('google_oauth_states');owned=true;
    for(const n of ['google_oauth_start_limits','google_auth_identities','google_registration_referrals','google_business_associations'])await createSecurity(n);
    for(const n of ['users','pro_profiles','client_profiles','policy_versions','cms_pages','referral_redemptions','credits_transactions','notifications','settings'])await D.createCollection(n);
    await D.collection('users').createIndex({email:1},{unique:true});
    for(const n of ['pro_profiles','client_profiles'])await D.collection(n).createIndex({userId:1},{unique:true});
    await D.collection('settings').insertOne({id:'global',referrerBonus:10,refereeBonus:20});
    const referrer={id:'fixture-referrer-profile',userId:'fixture-referrer',referralCode:'PRO-ABCDE',credits:30};
    await D.collection('pro_profiles').insertOne(referrer);
    const transaction=async(db,work)=>{assert.equal(db,D);const session=client.startSession();try{return await session.withTransaction(()=>work(session),{readConcern:{level:'snapshot'},writeConcern:{w:'majority'}});}finally{await session.endSession();}};
    const issueCookies=u=>jwt.buildAuthCookies(jwt.signAccessToken(u,{bindRecord:true}),jwt.signRefreshToken(u,{bindRecord:true}));
    const comparePassword=(p,h)=>bcrypt.compare(p,h);
    const deps={getDb:async()=>D,getSessionUser:jwt.getSessionUser,issueCookies,env,transaction,comparePassword,clearCookies:jwt.clearAuthCookies};
    const professional=identity('fixture-professional','professional@example.invalid');
    let signupExchanges=0;
    const signup=createGoogleSignupHandlers({...deps,hashPassword:p=>bcrypt.hash(p,4),locationForZip:()=>({lat:33.75,lng:-84.39}),redeem:async()=>{throw Error('injected pre-grant failure');},exchange:async({purpose})=>{assert.equal(purpose,'signup');signupExchanges++;return professional;}});
    const start=await signup.start(post('/api/auth/google/signup/start',{role:'pro',name:'Fixture Pro',agreements,referralCode:'PRO-ABCDE'}));
    assert.equal(start.status,200);const url=(await start.json()).authorizationUrl;
    const attempts=await Promise.all(Array.from({length:12},()=>signup.callback(callback(start,url,'/api/auth/google/signup/callback'))));
    const successes=attempts.filter(r=>r.headers.get('location')===origin+'/auth/google/complete');
    assert.equal(successes.length,1);assert.equal(signupExchanges,1);
    assert.equal(await D.collection('users').countDocuments(),1);
    assert.equal(await D.collection('google_auth_identities').countDocuments(),1);
    const user=await D.collection('users').findOne({email:professional.email});
    const profile=await D.collection('pro_profiles').findOne({userId:user.id});
    assert.equal(profile.credits,20);assert.equal(user.policyAcceptanceHistory.length,3);
    assert.equal(await D.collection('policy_versions').countDocuments(),3);
    assert.equal((await D.collection('google_registration_referrals').findOne({_id:user.id})).status,'pending');
    const cookies=cookiePairs(successes[0]);
    const access=cookies.find(c=>c.startsWith('pl_access_token='));
    const refresh=cookies.find(c=>c.startsWith('pl_refresh_token='));
    assert.ok(access&&refresh);
    assert.equal(jwt.verifyToken(access.split('=')[1]).record,'objectid:'+user._id.toHexString());
    assert.equal(jwt.verifyToken(refresh.split('=')[1]).record,'objectid:'+user._id.toHexString());
    const accessReq=()=>new Request(origin+'/api/auth/me',{headers:{cookie:access}});
    const refreshReq=()=>post('/api/auth/refresh',{},refresh);
    const refreshRoute=await refreshHandler(D,jwt);
    assert.equal((await jwt.getSessionUser(accessReq(),D)).id,user.id);
    const refreshed=await refreshRoute(refreshReq());assert.equal(refreshed.status,200);
    assert.equal(jwt.verifyToken((await refreshed.json()).token).record,'objectid:'+user._id.toHexString());
    // A role or destination change must fail even if a legacy writer omitted the version increment.
    for(const patch of [{role:'client'},{email:'changed@example.invalid'},{status:'suspended'},{tokenVersion:1}]){
      await D.collection('users').updateOne({_id:user._id},{$set:patch});
      assert.equal(await jwt.getSessionUser(accessReq(),D),null);
      assert.equal((await refreshRoute(refreshReq())).status,401);
      await D.collection('users').updateOne({_id:user._id},{$set:{role:user.role,email:user.email,status:user.status,tokenVersion:user.tokenVersion}});
    }
    const recovery=await Promise.all(Array.from({length:12},()=>reconcileGoogleRegistrationReferrals(D,redeemReferral,{env,now:new Date()})));
    assert.equal(recovery.reduce((n,x)=>n+x.completed,0),1);
    assert.equal((await D.collection('pro_profiles').findOne({_id:profile._id})).credits,40);
    assert.equal((await D.collection('pro_profiles').findOne({id:referrer.id})).credits,40);
    assert.equal(await D.collection('credits_transactions').countDocuments({type:'referral_bonus'}),2);
    assert.equal(await D.collection('referral_redemptions').countDocuments({state:'completed'}),1);
    assert.equal((await D.collection('google_registration_referrals').findOne({_id:user.id})).status,'completed');
    await reconcileGoogleRegistrationReferrals(D,redeemReferral,{env});
    assert.equal(await D.collection('credits_transactions').countDocuments({type:'referral_bonus'}),2);
    console.log('PASS actual replica-set signup replay, signed refresh and real referral ledger recovery');
    // An independently created, contact-verified password account explicitly links.
    const localIdentity=identity('fixture-local-subject','local@example.invalid');
    const local={_id:new ObjectId(),id:'fixture-local',email:localIdentity.email,role:'client',status:'active',tokenVersion:0,verifiedEmail:true,password:await bcrypt.hash('fixture-password',4)};
    await D.collection('users').insertOne(local);await D.collection('client_profiles').insertOne({id:'fixture-local-profile',userId:local.id});
    const localCookie='pl_access_token='+jwt.signAccessToken(local);
    let linkExchanges=0;
    const link=createGoogleLinkHandlers({...deps,exchange:async({purpose})=>{assert.equal(purpose,'link');linkExchanges++;return localIdentity;}});
    const linkStart=await link.start(post('/api/auth/google/link/start',{password:'fixture-password'},localCookie));
    assert.equal(linkStart.status,200);const linkUrl=(await linkStart.json()).authorizationUrl;
    const linkResults=await Promise.all(Array.from({length:8},()=>link.callback(callback(linkStart,linkUrl,'/api/auth/google/link/callback',localCookie))));
    assert.equal(linkResults.filter(r=>r.headers.get('location')===origin+'/client/dashboard?google=linked').length,1);assert.equal(linkExchanges,1);
    assert.equal((await resolveLinkedGoogleAccount(D,localIdentity,'client')).id,local.id);
    let loginExchanges=0;
    const login=createGoogleLoginHandlers({...deps,exchange:async()=>{loginExchanges++;return localIdentity;}});
    const loginStart=await login.start(post('/api/auth/google/start',{role:'client'}));assert.equal(loginStart.status,200);
    const loginUrl=(await loginStart.json()).authorizationUrl;
    const loginResponse=await login.callback(callback(loginStart,loginUrl,'/api/auth/google/callback'));
    assert.equal(loginResponse.headers.get('location'),origin+'/auth/google/complete');assert.equal(loginExchanges,1);
    const loginAccess=cookiePairs(loginResponse).find(c=>c.startsWith('pl_access_token='));
    const loginRefresh=cookiePairs(loginResponse).find(c=>c.startsWith('pl_refresh_token='));
    assert.ok(loginAccess&&loginRefresh);
    const unlink=createGoogleUnlinkHandler(deps);
    const invalid=await unlink(post('/api/auth/google/unlink',{password:'wrong'},loginAccess));assert.equal(invalid.status,409);
    const unlinked=await unlink(post('/api/auth/google/unlink',{password:'fixture-password'},loginAccess));assert.equal(unlinked.status,200);
    assert.ok(unlinked.headers.getSetCookie().every(c=>c.includes('Max-Age=0')));
    assert.equal((await D.collection('users').findOne({_id:local._id})).tokenVersion,1);
    assert.equal((await D.collection('google_auth_identities').findOne({_id:googleIdentityKey(localIdentity)})).status,'revoked');
    await assert.rejects(resolveLinkedGoogleAccount(D,localIdentity,'client'));
    assert.equal(await jwt.getSessionUser(new Request(origin,{headers:{cookie:loginAccess}}),D),null);
    assert.equal((await refreshRoute(post('/api/auth/refresh',{},loginRefresh))).status,401);
    console.log('PASS actual replica-set explicit link, login, unlink tombstone and session revocation');
    // Synthetic physical account replacement, preserving logical identifiers and version.
    await D.collection('users').deleteOne({_id:user._id});
    const replacement={...user,_id:new ObjectId()};
    await D.collection('users').insertOne(replacement);
    await assert.rejects(resolveLinkedGoogleAccount(D,professional,'pro'));
    assert.equal(await jwt.getSessionUser(accessReq(),D),null);
    assert.equal((await refreshRoute(refreshReq())).status,401);
    // The physical profile and historical credit markers remain untouched.
    assert.equal((await D.collection('pro_profiles').findOne({_id:profile._id})).credits,40);
    assert.equal(await D.collection('credits_transactions').countDocuments({type:'referral_bonus'}),2);
    console.log('PASS actual replacement-account denial with retained historical ledger');
  }finally{
    try{if(owned)await D.dropDatabase();}finally{
      await client.close();delete process.env.JWT_SECRET;
      if(previousNodeEnv===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previousNodeEnv;
      globalThis.fetch=previousFetch;
    }
  }
});
