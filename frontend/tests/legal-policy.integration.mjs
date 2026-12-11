/** Real API and Mongo integration for registration-only consent.
 * Run only with the disposable isolated launcher; never target normal data.
 */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createServer} from 'node:net';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {MongoClient} from 'mongodb';
import bcrypt from 'bcryptjs';
import {isolatedTarget} from './isolated-target.mjs';
const {base,uri,dbName}=isolatedTarget();
assert.equal(process.env.BACKEND_URL,'http://127.0.0.1:8001');
const mongo=new MongoClient(uri),checks=[],accounts={};
const fields=['acceptedTos','acceptedPrivacy','acceptedGuidelines','policyAcceptanceHistory'];
const legacyEvidence={
 acceptedTos:{at:new Date('2026-01-02T03:04:05.678Z'),version:'legacy-terms',note:'original terms evidence'},
 acceptedPrivacy:{at:new Date('2026-01-03T04:05:06.789Z'),version:'legacy-privacy'},
 acceptedGuidelines:{at:new Date('2026-01-04T05:06:07.890Z'),version:'legacy-guidelines'},
 policyAcceptanceHistory:[{slug:'terms',version:'older',at:new Date('2025-01-01T00:00:00Z')}]
};
const cookieFor=r=>r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
const agreements=policies=>Object.fromEntries(policies.map(p=>[p.slug,p.version]));
const check=message=>{checks.push(message);console.log('PASS',message);};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function availableLoopbackPort(){
 const server=createServer();
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const {port}=server.address();
 await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
 return port;
}
async function stopWorker(worker){
 if(worker.exitCode!==null||worker.signalCode!==null)return;
 await new Promise(resolve=>{
  const timeout=setTimeout(()=>{worker.kill('SIGKILL');resolve();},3000);
  timeout.unref();
  worker.once('exit',()=>{clearTimeout(timeout);resolve();});
  worker.kill('SIGTERM');
 });
}
async function startSecondWorker(){
 const port=await availableLoopbackPort();
 const frontendRoot=fileURLToPath(new URL('..',import.meta.url));
 const nextBin=path.join(frontendRoot,'node_modules/next/dist/bin/next');
 const worker=spawn(process.execPath,[nextBin,'start','--hostname','127.0.0.1','--port',String(port)],{
  cwd:frontendRoot,
  env:{...process.env,PORT:String(port),HOSTNAME:'127.0.0.1'},
  stdio:['ignore','ignore','pipe'],
 });
 let stderr='';
 worker.stderr.setEncoding('utf8').on('data',chunk=>{stderr=(stderr+chunk).slice(-4000);});
 const origin=`http://127.0.0.1:${port}`;
 try{
  for(let attempt=0;attempt<90;attempt++){
   if(worker.exitCode!==null)throw Error(`Second signup worker exited (${worker.exitCode}): ${stderr}`);
   try{
    const response=await fetch(`${origin}/api/legal`,{signal:AbortSignal.timeout(2000)});
    if(response.ok)return {worker,origin};
   }catch{}
   await wait(500);
  }
  throw Error(`Second signup worker did not become ready: ${stderr}`);
 }catch(error){
  await stopWorker(worker);
  throw error;
 }
}
async function api(path,cookie,body,method=body?'POST':'GET',direct=false){
 const response=await fetch((direct?process.env.BACKEND_URL:base)+path,{method,headers:{...(cookie?{cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 return {response,data:await response.json()};
}
async function signupAt(origin,body){
 const response=await fetch(origin+'/api/auth/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 return {response,data:await response.json()};
}
async function evidence(D,id){
 const row=await D.collection('users').findOne({id});
 return Object.fromEntries(fields.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));
}
function signupBody(role,versions){
 return {name:'Isolated registration test',email:'registration-'+randomUUID()+'@example.invalid',password:randomBytes(20).toString('hex'),role,agreements:versions};
}
async function simulateSignupFailureAndRetry(role,policies,failureStage='profile'){
 const profileCollection=role==='pro'?'pro_profiles':'client_profiles';
 const records=new Map(),profileFailure={pending:true,welcomeEmailPendingAtFailure:null};
 const cleanupFailure={pending:true};
 let ledgerFailurePending=true,welcomeEmailActivations=0;
 let uuid=0;
 const D={collection(name){
  if(!records.has(name))records.set(name,[]);
  const rows=records.get(name);
  return {
   findOne:async query=>rows.find(row=>Object.entries(query).every(([key,value])=>row[key]===value))||null,
   insertOne:async doc=>{
    if(name===profileCollection&&['profile','cleanup_profile','cleanup_user'].includes(failureStage)&&profileFailure.pending){
     rows.push({...doc});profileFailure.pending=false;
     profileFailure.welcomeEmailPendingAtFailure=records.get('users')?.find(user=>user.id===doc.userId)?.welcomeEmailPending;
     throw Error('simulated profile write acknowledgement failure');
    }
    rows.push({...doc});return {insertedId:doc.id};
   },
   deleteMany:async query=>{
    if(name===profileCollection&&failureStage==='cleanup_profile'&&cleanupFailure.pending){
     cleanupFailure.pending=false;throw Error('simulated profile cleanup failure');
    }
    const before=rows.length;records.set(name,rows.filter(row=>!Object.entries(query).every(([key,value])=>row[key]===value)));return {deletedCount:before-records.get(name).length};
   },
   deleteOne:async query=>{
    if(name==='users'&&failureStage==='cleanup_user'&&cleanupFailure.pending){
     cleanupFailure.pending=false;throw Error('simulated user cleanup failure');
    }
    const index=rows.findIndex(row=>Object.entries(query).every(([key,value])=>row[key]===value));if(index<0)return {deletedCount:0};rows.splice(index,1);return {deletedCount:1};
   },
   updateOne:async(query,update,options)=>{
    let row=rows.find(item=>Object.entries(query).every(([key,value])=>item[key]===value));
    if(!row&&options?.upsert){row={...query,...update.$setOnInsert};rows.push(row);}
    if(row&&update.$set){
      Object.assign(row,update.$set);
      if(name==='users'&&update.$set.welcomeEmailPending)welcomeEmailActivations++;
    }
    if(name==='credits_transactions'&&failureStage==='ledger'&&ledgerFailurePending){
      ledgerFailurePending=false;
      profileFailure.welcomeEmailPendingAtFailure=records.get('users')?.find(user=>user.id===row?.userId)?.welcomeEmailPending;
      throw Error('simulated welcome-credit ledger acknowledgement failure');
    }
    return {matchedCount:row?1:0,upsertedCount:row?1:0};
   },
  };
 }};
 const moduleContext=vm.createContext({Date,Response,Buffer,URL,Math,console});
 const source=await readFile(new URL('../app/api/auth/signup/route.js',import.meta.url),'utf8');
 const route=new vm.SourceTextModule(source,{context:moduleContext});
 const dependencies={
  '@/lib/referral-ledger.mjs':{redeemReferral:async()=>{}},
  '@/lib/legal-policies.mjs':{
   currentPolicies:async()=>policies,
   acceptancePatch:(accepted,current)=>accepted&&current.every(policy=>accepted[policy.slug]===policy.version)?{accepted:true}:null,
   archivePolicies:async()=>{},
  },
  '@/lib/api-helpers':{db:async()=>D,stripPwd:user=>user},
  bcryptjs:{default:{hashSync:()=>'$2a$10$isolated-test'}},
  uuid:{v4:()=>`isolated-signup-${++uuid}`},
  '@/lib/zips':{ZIPS:{},ATLANTA_CENTER:{lat:33.75,lng:-84.39}},
  '@/lib/jwt':{signAccessToken:()=> 'access',signRefreshToken:()=> 'refresh',buildAuthCookies:()=>[]},
  'next/server':{NextResponse:{json:(body,init)=>Response.json(body,init)}},
 };
 await route.link(specifier=>{
  const dependency=dependencies[specifier];
  if(!dependency)throw Error(`Missing isolated signup dependency: ${specifier}`);
  return new vm.SyntheticModule(Object.keys(dependency),function(){for(const [key,value] of Object.entries(dependency))this.setExport(key,value);},{context:moduleContext});
 });
 await route.evaluate();
 const {POST}=route.namespace;
 const body=signupBody(role,agreements(policies));
 const request=()=>({json:async()=>body});
 const failed=await POST(request());
 assert.equal(failed.status,500,`simulated ${role} ${failureStage} failure should return an error`);
 assert.equal(profileFailure.welcomeEmailPendingAtFailure,false,
  `${role} welcome email must not be eligible before signup completes`);
 assert.equal(records.get('credits_transactions')?.length||0,0,
  'a failed signup must not leave a welcome-credit entry');
 if(failureStage==='cleanup_profile'||failureStage==='cleanup_user'){
  assert.equal(records.get('users')?.length||0,1,`${role} failed cleanup must retain the user for retry recovery`);
  const cleanup=records.get('signup_cleanup')?.[0];
  assert.ok(cleanup,`${role} failed cleanup must be recorded`);
  assert.equal(cleanup.pending[failureStage==='cleanup_profile'?'profile':'user'],true);
 }else{
  assert.equal(records.get('users')?.length||0,0,`${role} profile failure must remove the new user`);
  assert.equal(records.get(profileCollection)?.length||0,0,`${role} profile failure must leave no profile`);
 }
 const retried=await POST(request());
 assert.equal(retried.status,200,`same ${role} signup should succeed on retry`);
 assert.equal(records.get('users').length,1);
 assert.equal(records.get(profileCollection).length,1);
 assert.equal(records.get('users')[0].welcomeEmailPending,true);
 assert.equal(records.get('signup_cleanup')?.length||0,0,
  'successful retry should remove the completed cleanup journal');
 assert.equal(records.get('credits_transactions')?.length||0,role==='pro'?1:0,
  'a retry must create only one professional welcome-credit entry');
 assert.equal(welcomeEmailActivations,1,'only the successful attempt may queue a welcome message');
}
async function rejectedSignup(D,role,versions){
 const body=signupBody(role,versions),r=await api('/api/auth/signup',null,body);
 assert.equal(r.response.status,409,JSON.stringify(r.data));
 assert.equal(r.data.code,'POLICY_ACCEPTANCE_REQUIRED');
 assert.equal(await D.collection('users').countDocuments({email:body.email}),0);
 for(const collection of ['client_profiles','pro_profiles']){
  assert.equal(await D.collection(collection).countDocuments({email:body.email}),0,
   `rejected ${role} signup must not create a ${collection} record`);
 }
}
try{
 await mongo.connect();const D=mongo.db(dbName);
 const initial=(await api('/api/legal')).data.policies;
 assert.equal(initial.length,3);
 for(const role of ['client','pro'])await simulateSignupFailureAndRetry(role,initial);
 await simulateSignupFailureAndRetry('pro',initial,'ledger');
 for(const failure of ['cleanup_profile','cleanup_user'])await simulateSignupFailureAndRetry('client',initial,failure);
 check('profile, welcome-credit, and independent cleanup failures remain recoverable and allow a clean retry');
 for(const role of ['client','pro']){
  for(const input of [undefined,{}, {terms:true,privacy:true,guidelines:true},agreements(initial.slice(0,2)),{...agreements(initial),terms:'stale'}])await rejectedSignup(D,role,input);
  const r=await api('/api/auth/signup',null,signupBody(role,agreements(initial)));
  assert.equal(r.response.status,200,JSON.stringify(r.data));
  const user=await D.collection('users').findOne({id:r.data.user.id});
  assert.equal(user.policyAcceptanceHistory.length,3);
  for(const [i,p] of initial.entries()){
   assert.equal(user[fields[i]].version,p.version);assert.ok(user[fields[i]].at instanceof Date);
   assert.ok(user.policyAcceptanceHistory.some(x=>x.slug===p.slug&&x.version===p.version));
   assert.equal((await D.collection('policy_versions').findOne({_id:p.version})).content,p.content);
  }
 }
 check('both registration roles reject stale or incomplete consent without user/profile records and accept exact current versions with timestamped evidence');
 for(const role of ['client','pro']){
  const body=signupBody(role,agreements(initial));
  const profileCollection=role==='client'?'client_profiles':'pro_profiles';
  assert.equal(await D.collection('users').countDocuments({email:body.email}),0);
  assert.equal(await D.collection('client_profiles').countDocuments({email:body.email}),0);
  assert.equal(await D.collection('pro_profiles').countDocuments({email:body.email}),0);
  const concurrent=await Promise.all([
   api('/api/auth/signup',null,body),
   api('/api/auth/signup',null,body),
  ]);
  assert.deepEqual(concurrent.map(r=>r.response.status).sort(),[200,409],
   `${role} concurrent duplicate signups must yield one account and one conflict`);
  assert.equal(await D.collection('users').countDocuments({email:body.email}),1);
  assert.equal(await D.collection(profileCollection).countDocuments({email:body.email}),1);
  const otherProfileCollection=role==='client'?'pro_profiles':'client_profiles';
  assert.equal(await D.collection(otherProfileCollection).countDocuments({email:body.email}),0);
  const repeated=await api('/api/auth/signup',null,body);
  assert.equal(repeated.response.status,409,JSON.stringify(repeated.data));
  assert.equal(await D.collection('users').countDocuments({email:body.email}),1);
  assert.equal(await D.collection(profileCollection).countDocuments({email:body.email}),1);
  assert.equal(await D.collection(otherProfileCollection).countDocuments({email:body.email}),0);
  const normalizedEmail=body.email.trim().toLowerCase();
  const mixedCaseRetry=await api('/api/auth/signup',null,{
   ...body,email:` \t${body.email.toUpperCase()} \n`
  });
  assert.equal(mixedCaseRetry.response.status,409,JSON.stringify(mixedCaseRetry.data));
  assert.equal(await D.collection('users').countDocuments({email:normalizedEmail}),1,
   `${role} mixed-case retry must leave exactly one user`);
  assert.equal(await D.collection(profileCollection).countDocuments({email:normalizedEmail}),1,
   `${role} mixed-case retry must leave exactly one matching profile`);
  assert.equal(await D.collection(otherProfileCollection).countDocuments({email:normalizedEmail}),0,
   `${role} mixed-case retry must not create the other role's profile`);
  const savedUser=await D.collection('users').findOne({email:normalizedEmail});
  const savedProfile=await D.collection(profileCollection).findOne({email:normalizedEmail});
  assert.equal(savedUser.role,role);
  assert.equal(savedProfile.userId,savedUser.id);
 }
 check('concurrent, repeated, and mixed-case client and professional retries return conflicts without duplicate accounts or profiles');
 const secondWorker=await startSecondWorker();
 try{
  for(const role of ['client','pro']){
   const body=signupBody(role,agreements(initial));
   const profileCollection=role==='client'?'client_profiles':'pro_profiles';
   const otherProfileCollection=role==='client'?'pro_profiles':'client_profiles';
   assert.equal(await D.collection('users').countDocuments({email:body.email}),0);
   const concurrent=await Promise.all([
    signupAt(base,body),
    signupAt(secondWorker.origin,body),
   ]);
   assert.deepEqual(concurrent.map(result=>result.response.status).sort(),[200,409],
    `${role} signups across separate app workers must yield one account and one conflict`);
   const savedUser=await D.collection('users').findOne({email:body.email});
   assert.ok(savedUser,`${role} cross-worker signup must create one user`);
   assert.equal(await D.collection('users').countDocuments({email:body.email}),1);
   assert.equal(await D.collection(profileCollection).countDocuments({email:body.email}),1,
    `${role} cross-worker signup must create one matching profile`);
   assert.equal(await D.collection(otherProfileCollection).countDocuments({email:body.email}),0,
    `${role} cross-worker signup must not create the other role's profile`);
   const savedProfile=await D.collection(profileCollection).findOne({email:body.email});
   assert.equal(savedProfile.userId,savedUser.id,
    `${role} cross-worker profile must belong to the single saved user`);
   assert.equal(savedUser.role,role);
  }
 }finally{
  await stopWorker(secondWorker.worker);
 }
 check('simultaneous client and professional signups across two app workers create one account and one matching profile each');
 for(const role of ['client','pro','moderator','subAdmin','admin']){
  const id=randomUUID(),email='legacy-'+randomUUID()+'@example.invalid',password=randomBytes(20).toString('hex');
  await D.collection('users').insertOne({id,email,name:'Legacy '+role,role,password:await bcrypt.hash(password,10),tokenVersion:0,createdAt:new Date(),...(role==='client'?legacyEvidence:{})});
  const before=await evidence(D,id);
  const signed=await api('/api/auth/login',null,{email,password,role:role==='client'||role==='pro'?role:'admin'});
  assert.equal(signed.response.status,200,JSON.stringify(signed.data));
  assert.equal(signed.data.policyAcceptanceRequired,false);
  const cookie=cookieFor(signed.response);accounts[role]={id,cookie,before};
  assert.deepEqual((await api('/api/auth/session',cookie)).data,{authenticated:true});
  assert.equal((await api('/api/auth/me',cookie)).response.status,200);
  assert.equal((await api('/api/legal?status=1',cookie)).data.required,false);
  for(const description of ['', '   ', null, 42, 'x'.repeat(4001)]) {
   const invalid=await api('/api/classify-job',cookie,{description},'POST',true);
   assert.equal(invalid.response.status,400);
   assert.equal(invalid.data.code,'AI_INVALID_DESCRIPTION');
  }
  assert.deepEqual(await evidence(D,id),before);
 }
 check('all five existing account roles sign in and access native authentication without current consent or acceptance writes');
 const client=accounts.client,admin=accounts.admin;
 const ownFavorites='/api/favorites?userId='+encodeURIComponent(client.id);
 assert.equal((await api(ownFavorites,client.cookie)).response.status,200);
 assert.equal((await api('/api/favorites?userId='+encodeURIComponent(accounts.pro.id),client.cookie)).response.status,403);
 assert.equal((await api(ownFavorites,null)).response.status,401);
 assert.equal((await api('/api/classify-job',null,{description:''},'POST',true)).response.status,401);
 for(const role of ['client','pro','moderator']){
  assert.equal((await api('/api/admin/users',accounts[role].cookie)).response.status,403);
  assert.equal((await api('/api/cms',accounts[role].cookie,{slug:'terms',title:'forbidden',content:'forbidden',expectedVersion:initial[0].version},'PUT')).response.status,403);
 }
 assert.equal((await api('/api/cms',null,{slug:'terms',title:'forbidden',content:'forbidden'},'PUT')).response.status,401);
 await D.collection('users').updateOne({id:client.id},{$set:{status:'suspended'}});
 assert.deepEqual((await api('/api/auth/session',client.cookie)).data,{authenticated:false});
 assert.equal((await api(ownFavorites,client.cookie)).response.status,401);
 assert.equal((await api('/api/classify-job',client.cookie,{description:''},'POST',true)).response.status,401);
 await D.collection('users').updateOne({id:client.id},{$unset:{status:1},$inc:{tokenVersion:1}});
 assert.equal((await api('/api/auth/me',client.cookie)).response.status,401);
 assert.equal((await api(ownFavorites,client.cookie)).response.status,401);
 // Restore only the isolated test identity for subsequent publication tests.
 await D.collection('users').updateOne({id:client.id},{$set:{tokenVersion:0}});
 check('guest, cross-account, nonadmin, suspended-account and revoked-token protections remain active');
 for(const slug of ['terms','privacy','guidelines']){
  const before=(await api('/api/legal',admin.cookie)).data.policies;
  const page=before.find(p=>p.slug===slug);
  const published=await api('/api/cms',admin.cookie,{slug,title:page.title,content:page.content+'\n\nIsolated validation revision '+randomUUID(),expectedVersion:page.version},'PUT');
  assert.equal(published.response.status,200,JSON.stringify(published.data));
  await rejectedSignup(D,'client',agreements(before));
  assert.equal((await api('/api/legal?status=1',client.cookie)).data.required,false);
  assert.equal((await api(ownFavorites,client.cookie)).response.status,200);
  assert.equal((await api('/api/auth/me',admin.cookie)).response.status,200);
  assert.equal((await D.collection('policy_versions').findOne({_id:page.version})).content,page.content);
  for(const account of Object.values(accounts))assert.deepEqual(await evidence(D,account.id),account.before);
 }
 check('policy publication archives prior content and rejects stale signup without interrupting existing accounts');
 // The legacy acceptance API is retained for explicit voluntary submissions,
  // not called by login, navigation, the proxy or publication.
 const current=(await api('/api/legal',client.cookie)).data.policies;
 const request={agreements:agreements(current)};
 const victimBefore=await evidence(D,accounts.pro.id);
 assert.equal((await api('/api/tos',client.cookie,{tos:true,privacy:true,guidelines:true})).response.status,409);
 const concurrent=await Promise.all([api('/api/legal',client.cookie,request),api('/api/legal',client.cookie,request)]);
 assert.ok(concurrent.every(r=>r.response.status===200),JSON.stringify(concurrent.map(r=>r.data)));
 const after=await evidence(D,client.id);
 for(const field of fields.slice(0,3)){
  const saved=after.policyAcceptanceHistory.filter(x=>x.field===field&&x.evidence?.version===legacyEvidence[field].version);
  assert.equal(saved.length,1);assert.deepEqual(saved[0].evidence,legacyEvidence[field]);
 }
 assert.ok(after.policyAcceptanceHistory.some(x=>x.version==='older'));
 assert.equal((await api('/api/legal',client.cookie,{...request,userId:accounts.pro.id})).response.status,200);
 assert.deepEqual(await evidence(D,client.id),after);
 assert.deepEqual(await evidence(D,accounts.pro.id),victimBefore);
 const list=await api('/api/admin/users?limit=1000',admin.cookie);
 assert.equal(list.response.status,200);
 assert.ok(list.data.find(u=>u.id===client.id).policyStatus.every(p=>p.accepted&&p.acceptedAt&&p.acceptedVersion));
 assert.ok(list.data.find(u=>u.id===admin.id).policyStatus.every(p=>!p.accepted));
 for(const path of ['/terms','/privacy','/guidelines','/forgot-password','/reset-password'])assert.equal((await fetch(base+path)).status,200);
 check('explicit voluntary acceptance preserves historical evidence, reporting and public legal pages');
 await mkdir('../generated-artifacts',{recursive:true});
 await writeFile('../generated-artifacts/policy-integration-results.json',JSON.stringify({checks,dbName},null,2));
 console.log('PASS '+checks.length+' registration-only integration groups');
}finally{await mongo.close();}
