/** Real API and Mongo integration for registration-only consent.
 * Run only with the disposable isolated launcher; never target normal data.
 */
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {writeFile,mkdir} from 'node:fs/promises';
import {MongoClient} from 'mongodb';
import bcrypt from 'bcryptjs';
import {signAccessToken,signRefreshToken} from '../lib/jwt.js';
import {googleIdentityKey,resolveLinkedGoogleAccount} from '../lib/google-linked-account.mjs';
import {GOOGLE_ISSUER} from '../lib/google-oidc.mjs';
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
async function api(path,cookie,body,method=body?'POST':'GET',direct=false){
 const response=await fetch((direct?process.env.BACKEND_URL:base)+path,{method,headers:{...(cookie?{cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 return {response,data:await response.json()};
}
async function evidence(D,id){
 const row=await D.collection('users').findOne({id});
 return Object.fromEntries(fields.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));
}
function signupBody(role,versions){
 return {name:'Isolated registration test',email:'registration-'+randomUUID()+'@example.invalid',password:randomBytes(20).toString('hex'),role,agreements:versions};
}
async function rejectedSignup(D,role,versions){
 const body=signupBody(role,versions),r=await api('/api/auth/signup',null,body);
 assert.equal(r.response.status,409,JSON.stringify(r.data));
 assert.equal(r.data.code,'POLICY_ACCEPTANCE_REQUIRED');
 assert.equal(await D.collection('users').countDocuments({email:body.email}),0);
}
try{
 await mongo.connect();const D=mongo.db(dbName);
 const initial=(await api('/api/legal')).data.policies;
 assert.equal(initial.length,3);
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
 check('both registration roles require all three exact current versions and persist timestamped evidence');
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
 // not called by login, navigation, middleware or publication.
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
 // Real loopback middleware/proxy requests: disabled provider routes must be
 // reachable before authentication, but private association operations must not be.
 for(const direct of [false,true]){
  const status=await api('/api/auth/google/status',null,undefined,'GET',direct);
  assert.equal(status.response.status,200);
  assert.deepEqual(status.data,{loginEnabled:false,linkEnabled:false,signupEnabled:false,unlinkEnabled:false});
  for(const path of ['/api/auth/google/start','/api/auth/google/signup/start'])assert.equal((await api(path,null,{role:'client'},'POST',direct)).response.status,503);
  for(const path of ['/api/auth/google/callback','/api/auth/google/signup/callback'])assert.equal((await api(path,null,undefined,'GET',direct)).response.status,503);
  for(const path of ['/api/auth/google/link/start','/api/auth/google/unlink','/api/auth/google/business/start'])assert.equal((await api(path,null,{},'POST',direct)).response.status,401);
 }
 check('real middleware and native proxy expose held pre-session Google methods only');
 // There is no approved account-erasure route. Verify DELETE attempts cannot
 // erase an account; never simulate deletion of a pre-existing or seeded user.
 const target=accounts.pro.id;
 const beforeDelete=await D.collection('users').findOne({id:target});
 for(const [path,cookie] of [['/api/admin/users/'+target,admin.cookie],['/api/auth/account',accounts.pro.cookie]]){
  for(const direct of [false,true]){
   const res=await fetch((direct?process.env.BACKEND_URL:base)+path,{method:'DELETE',headers:{cookie}});
   assert.ok([404,405].includes(res.status),path+' '+res.status);
  }
 }
 assert.deepEqual(await D.collection('users').findOne({_id:beforeDelete._id}),beforeDelete);
 check('unimplemented account-erasure methods remain unavailable through both HTTP entry points');
 const disposable={id:randomUUID(),email:'oauth-deletion-'+randomUUID()+'@example.invalid',role:'client',status:'active',tokenVersion:0};
 const created=await D.collection('users').insertOne({...disposable});
 const user={...disposable,_id:created.insertedId};
 const profile={id:randomUUID(),userId:user.id};
 await D.collection('client_profiles').insertOne(profile);
 const identity={issuer:GOOGLE_ISSUER,subject:'test-'+randomUUID(),email:user.email,emailVerified:true};
 const link={_id:googleIdentityKey(identity),issuer:identity.issuer,subject:identity.subject,userId:user.id,userRecordId:user._id,accountTokenVersion:0,status:'linked',revokedAt:null};
 await D.collection('google_auth_identities').insertOne(link);
 const access=signAccessToken(user,{bindRecord:true}),refresh=signRefreshToken(user,{bindRecord:true});
 const boundCookie='pl_access_token='+access+'; pl_refresh_token='+refresh;
 assert.equal((await resolveLinkedGoogleAccount(D,identity,'client')).id,user.id);
 assert.deepEqual((await api('/api/auth/session',boundCookie)).data,{authenticated:true});
 assert.equal((await api('/api/auth/refresh',boundCookie,{},'POST')).response.status,200);
 assert.equal((await api('/api/classify-job',boundCookie,{description:''},'POST',true)).response.status,400);
 assert.equal((await D.collection('users').deleteOne({_id:user._id,id:user.id,email:user.email})).deletedCount,1);
 async function denyOrphan(){
  await assert.rejects(resolveLinkedGoogleAccount(D,identity,'client'));
  assert.deepEqual((await api('/api/auth/session',boundCookie)).data,{authenticated:false});
  assert.equal((await api('/api/auth/refresh',boundCookie,{},'POST')).response.status,401);
  assert.equal((await api('/api/classify-job',boundCookie,{description:''},'POST',true)).response.status,401);
 }
 await denyOrphan();
 assert.equal(Object.hasOwn(disposable,'_id'),false);
 const replacement=await D.collection('users').insertOne({...disposable});
 assert.notEqual(String(replacement.insertedId),String(user._id));
 await denyOrphan();
 assert.equal((await D.collection('google_auth_identities').findOne({_id:link._id})).userRecordId.toString(),user._id.toString());
 check('actual synthetic deletion/replacement denies orphaned Google identity, signed access, refresh and native requests; evidence retained');
 await mkdir('../generated-artifacts',{recursive:true});
 await writeFile('../generated-artifacts/policy-integration-results.json',JSON.stringify({checks,dbName},null,2));
 console.log('PASS '+checks.length+' registration-only integration groups');
}finally{await mongo.close();}
