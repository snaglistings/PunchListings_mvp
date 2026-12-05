/**
 * Run only against scripts/run-policy-staging.sh. Uses a separate MongoDB
 * database and never changes the application's normal users or policies.
 */
import assert from 'node:assert/strict';
import {randomUUID, randomBytes} from 'node:crypto';
import {writeFile, mkdir} from 'node:fs/promises';
import {MongoClient} from 'mongodb';
import bcrypt from 'bcryptjs';

const dbName = process.env.POLICY_TEST_DB_NAME || 'policy_staging_20261204_194139';
assert.match(dbName, /^policy_staging_[a-zA-Z0-9_]+$/);
const base = 'http://127.0.0.1:5000';
const mongo = new MongoClient('mongodb://127.0.0.1:27017');
const checks = [];
const accounts = {};
const legacyEvidence={
  acceptedTos:{at:new Date('2026-01-02T03:04:05.678Z'),version:'2026-01-01',note:'original terms evidence'},
  acceptedPrivacy:{at:new Date('2026-01-03T04:05:06.789Z'),version:'legacy-privacy'},
  acceptedGuidelines:{at:new Date('2026-01-04T05:06:07.890Z'),version:'legacy-guidelines'},
};
async function assertLegacyPreserved(D){
  const user=await D.collection('users').findOne({id:accounts.client.id});
  for(const [field,value] of Object.entries(legacyEvidence)){
    const rows=user.policyAcceptanceHistory.filter(r=>r.field===field&&r.evidence?.version===value.version);
    assert.equal(rows.length,1,`one original ${field} snapshot`);
    assert.deepEqual(rows[0].evidence,value);
    assert.equal(rows[0].at.getTime(),value.at.getTime());
    assert.equal(rows[0].version,value.version);
  }
  return user;
}
const cookieFor = response => response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
async function api(path, cookie, body, method = body ? 'POST' : 'GET', direct = false) {
  const response = await fetch((direct ? 'http://127.0.0.1:8001' : base) + path, {
    method, headers:{...(cookie?{cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{}),
  });
  const data = await response.json();
  return {response,data};
}
const agreements = policies => Object.fromEntries(policies.map(p=>[p.slug,p.version]));
async function accept(account) {
  const current = await api('/api/legal', account.cookie);
  assert.equal(current.response.status,200);
  const result = await api('/api/legal',account.cookie,{agreements:agreements(current.data.policies)});
  assert.equal(result.response.status,200,JSON.stringify(result.data));
  return current.data.policies;
}
const check = text => {checks.push(text);console.log('PASS',text);};

try {
  await mongo.connect();
  const D = mongo.db(dbName);
  assert.equal((await api('/api/legal')).response.status,200);
  const initial = (await api('/api/legal')).data.policies;
  for (const body of [
    {}, {terms:initial[0].version}, agreements(initial.slice(0,2)),
    {...agreements(initial),terms:'stale'},
  ]) {
    const signup = await api('/api/auth/signup',null,{
      email:`policy-rejected-${randomUUID()}@example.invalid`,
      password:randomBytes(20).toString('hex'),role:'client',agreements:body,
    });
    assert.equal(signup.response.status,409);
  }
  check('signup rejects missing, incomplete and outdated confirmations');
  for (const role of ['client','pro']) {
    const result = await api('/api/auth/signup',null,{
      name:'Isolated policy signup',email:`policy-signup-${randomUUID()}@example.invalid`,
      password:randomBytes(20).toString('hex'),role,agreements:agreements(initial),
    });
    assert.equal(result.response.status,200,JSON.stringify(result.data));
    const stored = await D.collection('users').findOne({id:result.data.user.id});
    assert.ok(stored,'signup must use the isolated staging database');
    assert.equal(stored.policyAcceptanceHistory.length,3);
  }
  check('client and professional registration record three current acceptances');

  for (const role of ['client','pro','moderator','subAdmin','admin']) {
    const id=randomUUID(), email=`policy-${role.toLowerCase()}-${id}@example.invalid`, password=randomBytes(20).toString('hex');
    await D.collection('users').insertOne({id,email,name:`Policy fixture ${role}`,role,password:await bcrypt.hash(password,10),tokenVersion:0,createdAt:new Date(),...(role==='client'?legacyEvidence:{})});
    const signed=await api('/api/auth/login',null,{email,password,role:role==='pro'?'pro':role==='client'?'client':'admin'});
    assert.equal(signed.response.status,200,JSON.stringify(signed.data));
    accounts[role]={id,email,password,cookie:cookieFor(signed.response)};
    const status=await api('/api/legal',accounts[role].cookie);
    assert.equal(status.data.required,true);
    assert.equal((await api('/api/favorites',accounts[role].cookie)).response.status,428);
    assert.equal((await api('/api/classify-job',accounts[role].cookie,{description:''},'POST',true)).response.status,428);
    assert.equal((await api('/api/legal',accounts[role].cookie,{tos:true,privacy:true,guidelines:true})).response.status,409);
    if(role==='client'){
      const request={agreements:agreements(status.data.policies)};
      const concurrent=await Promise.all([api('/api/legal',accounts.client.cookie,request),api('/api/legal',accounts.client.cookie,request)]);
      assert.ok(concurrent.every(r=>r.response.status===200),JSON.stringify(concurrent.map(r=>r.data)));
      const beforeRetry=await assertLegacyPreserved(D);
      await accept(accounts.client);
      assert.deepEqual((await assertLegacyPreserved(D)).policyAcceptanceHistory,beforeRetry.policyAcceptanceHistory);
    }else await accept(accounts[role]);
    assert.equal((await api('/api/legal',accounts[role].cookie)).data.required,false);
    assert.equal((await api('/api/auth/me',accounts[role].cookie)).response.status,200);
  }
  check('all five account roles are gated, including direct FastAPI access, and can accept');
  check('dated pre-existing evidence survives concurrent first acceptance and an idempotent retry');

  const victimBefore=await D.collection('users').findOne({id:accounts.pro.id});
  assert.equal((await api('/api/legal',accounts.client.cookie,{userId:accounts.pro.id,agreements:agreements(initial)})).response.status,200);
  const victimAfter=await D.collection('users').findOne({id:accounts.pro.id});
  assert.deepEqual(victimAfter,victimBefore);
  assert.equal((await api('/api/tos',accounts.client.cookie,{tos:true,privacy:true,guidelines:true})).response.status,409);
  check('acceptance cannot be fabricated for another account or via the legacy boolean endpoint');

  for (const role of ['client','pro','moderator']) {
    assert.equal((await api('/api/cms',accounts[role].cookie,{slug:'terms',title:'forbidden',content:'forbidden',expectedVersion:initial[0].version},'PUT')).response.status,403);
    assert.equal((await api('/api/admin/users',accounts[role].cookie)).response.status,403);
  }
  assert.equal((await api('/api/cms',null,{slug:'terms',title:'forbidden',content:'forbidden'},'PUT')).response.status,401);
  check('guests and non-administrators cannot publish policies or inspect user acceptance');

  for (const slug of ['terms','privacy','guidelines']) {
    const before=(await api('/api/legal',accounts.admin.cookie)).data.policies;
    const page=before.find(p=>p.slug===slug);
    const published=await api('/api/cms',accounts.admin.cookie,{slug,title:page.title,content:page.content+'\n\nIsolated validation revision '+randomUUID(),expectedVersion:page.version},'PUT');
    assert.equal(published.response.status,200,JSON.stringify(published.data));
    assert.equal((await api('/api/legal',accounts.client.cookie)).data.required,true);
    assert.equal((await api('/api/favorites',accounts.client.cookie)).response.status,428);
    assert.equal((await api('/api/legal',accounts.client.cookie,{agreements:agreements(before)})).response.status,409);
    await accept(accounts.admin);
    await accept(accounts.client);
    await assertLegacyPreserved(D);
    const archived=await D.collection('policy_versions').findOne({_id:page.version});
    assert.equal(archived.content,page.content);
  }
  check('each policy can be published, old content is preserved, and updated acceptance is required');
  for (const account of Object.values(accounts)) await accept(account);
  const listing=await api('/api/admin/users?limit=1000',accounts.admin.cookie);
  assert.equal(listing.response.status,200);
  const users=Array.isArray(listing.data)?listing.data:listing.data.users;
  const row=users.find(u=>u.id===accounts.client.id);
  assert.ok(row);
  assert.equal(row.policyStatus.length,3);
  assert.ok(row.policyStatus.every(p=>p.accepted&&p.acceptedAt&&p.acceptedVersion));
  const history=(await D.collection('users').findOne({id:accounts.client.id})).policyAcceptanceHistory;
  assert.ok(history.length>=12);
  check('administrator reporting includes accepted versions/dates and history survives updates');
  assert.equal((await api('/api/classify-job',accounts.client.cookie,{description:''},'POST',true)).response.status,400);
  for (const path of ['/terms','/privacy','/guidelines','/forgot-password','/reset-password']) {
    assert.equal((await fetch(base+path,{headers:{cookie:accounts.client.cookie}})).status,200);
  }
  check('current acceptance reaches native handlers; public legal and recovery pages remain accessible');

  await mkdir('../generated-artifacts',{recursive:true});
  await writeFile('../generated-artifacts/policy-browser-fixtures.json',JSON.stringify({dbName,accounts},null,2));
  await writeFile('../generated-artifacts/policy-integration-results.json',JSON.stringify({checks,dbName},null,2));
  console.log(`PASS ${checks.length} real policy integration groups`);
} finally {
  await mongo.close();
}
