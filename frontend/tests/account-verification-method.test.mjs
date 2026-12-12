import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as av from '../lib/account-verification.mjs';
import {uniqueIdentity} from '../lib/document-workflow.mjs';
import {uniqueProfile} from '../lib/core-integrity.mjs';
async function fixture({replacement=false,duplicate=false,legacy=false,stale=false,changeAccountBeforeUserWrite=false}={}){
 const previousEmailVerifiedAt=new Date('2024-01-01T00:00:00.000Z');
 const secret='fixture-secret',u={_id:'user-doc',id:'u',role:'pro',email:'u@example.test',tokenVersion:2,status:'active',verifiedEmail:false,verifiedEmailAt:previousEmailVerifiedAt,verifiedEmailDestination:'previous@example.test'},p={_id:'p-doc',id:'p',userId:'u',email:'u@example.test',verifiedEmail:false,verifiedEmailAt:previousEmailVerifiedAt,verifiedEmailDestination:'previous@example.test'};
 const id='pro:u:email',challenge=av.newChallenge(secret,id,u.email,Date.now()-1000);
 Object.assign(challenge.record,{state:'ready',...(!legacy?{accountDocumentId:replacement?'old-doc':u._id,accountEmail:u.email,accountRole:u.role,accountTokenVersion:2}:{})});
 const writes=[];
 const D={collection:n=>({findOne:async q=>{if(n==='users')return q._id?.$ne?(duplicate?{_id:'duplicate'}:null):u;if(n==='pro_profiles')return q._id?.$ne?null:p;return challenge.record;},updateOne:async(q,v)=>{if(n==='users'&&changeAccountBeforeUserWrite&&v.$set?.verifiedEmail===true)u.tokenVersion++;writes.push({n,q,v});return {matchedCount:n==='users'&&(stale||changeAccountBeforeUserWrite)?0:1};}})};
 const ctx=vm.createContext({Date,Response,process:{env:{JWT_SECRET:secret}}});
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(b,status=200)=>Response.json(b,{status})},'@/lib/jwt':{getUserFromRequest:async()=>u},'@/lib/document-workflow.mjs':{uniqueIdentity},'@/lib/core-integrity.mjs':{uniqueProfile},'@/lib/account-verification.mjs':av,'@/lib/email':{sendEmail:async()=>{throw Error('provider must not run');}},'@/lib/sms':{sendSms:async()=>{throw Error('provider must not run');}}};
 const m=new vm.SourceTextModule(await readFile(new URL('../app/api/auth/verification/route.js',import.meta.url),'utf8'),{context:ctx});await m.link(s=>new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v);},{context:ctx}));await m.evaluate();
 return {writes,user:u,profile:p,confirm:()=>m.namespace.POST({json:async()=>({channel:'email',action:'confirm',code:challenge.code})})};
}
test('verification denies replaced, unbound, duplicate and stale accounts',async()=>{for(const options of [{replacement:true},{legacy:true},{duplicate:true},{stale:true}]){const f=await fixture(options);const r=await f.confirm();assert.ok([401,409].includes(r.status));if(options.stale){assert.deepEqual([f.profile.verifiedEmail,f.profile.verifiedEmailAt,f.profile.verifiedEmailDestination],[false,new Date('2024-01-01T00:00:00.000Z'),'previous@example.test']);assert.equal(f.writes.filter(w=>w.n==='pro_profiles').length,0,'a stale account must not update the professional profile');}else assert.equal(f.writes.length,0);}});
test('verification updates only exact account and professional documents',async()=>{const f=await fixture();assert.equal((await f.confirm()).status,200);const user=f.writes.find(w=>w.n==='users'),profile=f.writes.find(w=>w.n==='pro_profiles');assert.equal(user.q._id,'user-doc');assert.equal(user.q.tokenVersion,2);assert.equal(profile.q._id,'p-doc');assert.equal(profile.q.userId,'u');});
test('email confirmation rejects an account change before the conditional user write',async()=>{
 const f=await fixture({changeAccountBeforeUserWrite:true});
 const response=await f.confirm();
 assert.equal(response.status,409,'the account change should invalidate the pending confirmation');
 const userUpdate=f.writes.find(write=>write.n==='users'&&write.v.$set?.verifiedEmail===true);
 assert.ok(userUpdate,'the route should attempt its conditional user update');
 assert.equal(userUpdate.q.tokenVersion,2,'the user update must remain conditional on the validated token version');
 const profileWrites=f.writes.filter(write=>write.n==='pro_profiles');
 assert.equal(profileWrites.length,0,'the professional profile must not be written if the account changed');
 assert.equal(f.user.tokenVersion,3,'the concurrent account change should be retained');
 assert.deepEqual([f.user.verifiedEmail,f.user.verifiedEmailAt,f.user.verifiedEmailDestination],[false,new Date('2024-01-01T00:00:00.000Z'),'previous@example.test']);
 assert.deepEqual([f.profile.verifiedEmail,f.profile.verifiedEmailAt,f.profile.verifiedEmailDestination],[false,new Date('2024-01-01T00:00:00.000Z'),'previous@example.test']);
});

async function professionalFixture(channel,{failProfileWrites=0,failProfileWritesAfterCommit=0,simultaneousChallengeReads=0}={}){
 const secret='professional-fixture-secret',field=channel==='email'?'verifiedEmail':'verifiedPhone';
 const destination=channel==='email'?'pro@example.test':'+14155550124';
 const originalDestination=channel==='email'?'previous@example.test':'+14155550123';
 const previousVerifiedAt=new Date('2024-01-01T00:00:00.000Z');
 const user={_id:'pro-user-doc',id:'pro-u',role:'pro',email:'pro@example.test',tokenVersion:4,status:'active',phone:originalDestination,verifiedEmail:false,verifiedEmailAt:previousVerifiedAt,verifiedEmailDestination:'previous@example.test',verifiedPhone:false,verifiedPhoneAt:previousVerifiedAt,verifiedPhoneDestination:originalDestination};
 const actor={...user},profile={_id:'pro-profile-doc',id:'pro-p',userId:user.id,email:'previous@example.test',phone:originalDestination,verifiedEmail:false,verifiedEmailAt:previousVerifiedAt,verifiedEmailDestination:'previous@example.test',verifiedPhone:false,verifiedPhoneAt:previousVerifiedAt,verifiedPhoneDestination:originalDestination};
 const challengeId='pro:pro-u:'+channel,records=new Map(),writes=[],sentMessages=[];
 const matches=(query,document)=>{
  if(!document)return false;
  return Object.entries(query).every(([key,expected])=>{
   if(key==='$or')return expected.some(branch=>matches(branch,document));
   const actual=document[key];
   if(expected instanceof Date)return actual instanceof Date&&actual.getTime()===expected.getTime();
   if(expected&&typeof expected==='object'&&!Array.isArray(expected)){
    if('$ne'in expected)return actual!==expected.$ne;
    if('$gt'in expected)return actual>expected.$gt;
   }
   return expected===null?actual==null:actual===expected;
  });
 };
 let challengeReads=0,releaseChallengeReads;
 const challengeReadBarrier=simultaneousChallengeReads?new Promise(resolve=>{releaseChallengeReads=resolve;}):null;
 const D={collection:name=>({
  findOne:async query=>{
   if(name==='users')return matches(query,user)?structuredClone(user):null;
   if(name==='pro_profiles')return matches(query,profile)?structuredClone(profile):null;
   if(name==='account_verifications'){
    const record=records.get(query._id);
    if(record&&challengeReadBarrier){
     challengeReads++;
     if(challengeReads===simultaneousChallengeReads)releaseChallengeReads();
     await challengeReadBarrier;
    }
    return record&&matches(query,record)?structuredClone(record):null;
   }
   return null;
  },
  insertOne:async document=>{
   if(records.has(document._id))throw Object.assign(Error('duplicate verification id'),{code:11000});
   records.set(document._id,structuredClone(document));
   return {insertedId:document._id};
  },
  updateOne:async(query,update)=>{
   const document=name==='users'?user:name==='pro_profiles'?profile:name==='account_verifications'?records.get(query._id):null;
   if(!matches(query,document))return {matchedCount:0};
   writes.push({name,query,update});
   let failAfterCommit=false;
   if(name==='pro_profiles'&&update.$set?.[field]===true&&failProfileWrites>0){
    failProfileWrites--;
    throw new Error('simulated professional profile write failure');
   }
   if(name==='pro_profiles'&&update.$set?.[field]===true&&failProfileWritesAfterCommit>0){
    failProfileWritesAfterCommit--;
    failAfterCommit=true;
   }
   if(update.$set)Object.assign(document,update.$set);
   if(update.$unset)for(const key of Object.keys(update.$unset))delete document[key];
   if(failAfterCommit)throw new Error('simulated professional profile write failure after commit');
   return {matchedCount:1};
  },
 })};
 const ctx=vm.createContext({Date,Response,process:{env:{JWT_SECRET:secret}}});
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>Response.json(body,{status})},'@/lib/jwt':{getUserFromRequest:async()=>actor},'@/lib/document-workflow.mjs':{uniqueIdentity},'@/lib/core-integrity.mjs':{uniqueProfile},'@/lib/account-verification.mjs':av,'@/lib/email':{sendEmail:async message=>{sentMessages.push(message);return {status:'sent',msgId:'mock-email-message'};}},'@/lib/sms':{sendSms:async message=>{sentMessages.push(message);return {status:'sent',sid:'mock-sms-message'};}}};
 const route=new vm.SourceTextModule(await readFile(new URL('../app/api/auth/verification/route.js',import.meta.url),'utf8'),{context:ctx});
 await route.link(specifier=>new vm.SyntheticModule(Object.keys(deps[specifier]),function(){for(const [key,value] of Object.entries(deps[specifier]))this.setExport(key,value);},{context:ctx}));
 await route.evaluate();
 const post=body=>route.namespace.POST({json:async()=>body});
 return {user,profile,writes,sentMessages,records,post,channel,field,destination,originalDestination,challengeId,previousVerifiedAt};
}

test('professional profile outages preserve each code for one successful retry only',async()=>{
 for(const channel of ['email','phone']){
  for(const failureMode of ['before-write','after-write']){
  const f=await professionalFixture(channel,{
   failProfileWrites:failureMode==='before-write'?1:0,
   failProfileWritesAfterCommit:failureMode==='after-write'?1:0,
  });
  const issued=await f.post({channel,action:'send',...(channel==='phone'?{phone:f.destination}:{})});
  assert.equal(issued.status,200,`${channel}: mocked provider should accept the challenge`);
  assert.equal(f.sentMessages.length,1,`${channel}: only the mocked provider should receive the code`);
  const code=f.sentMessages[0].body.match(/\b(\d{6})\b/)?.[1];
  assert.ok(code,`${channel}: mocked provider should capture the challenge code`);

  const failed=await f.post({channel,action:'confirm',code});
  assert.equal(failed.status,503,`${channel} ${failureMode}: profile outage should be retryable`);
  assert.match((await failed.json()).error,/code is still valid; retry with the same code/i);
  assert.equal(f.records.get(f.challengeId).state,'ready',`${channel} ${failureMode}: failed profile save must not consume the challenge`);
  assert.ok(f.records.get(f.challengeId).hash,`${channel} ${failureMode}: failed profile save must retain the code hash`);
  const userVerificationWrites=f.writes.filter(write=>write.name==='users'&&write.update.$set?.[f.field]!==undefined);
  assert.equal(userVerificationWrites[0]?.update.$set?.[f.field],true,`${channel}: user should be updated before the professional profile write`);
  assert.equal(userVerificationWrites[1]?.update.$set?.[f.field],false,`${channel}: failed profile write should roll back the user verification flag`);
  const failedProfileWriteIndex=f.writes.findIndex(write=>write.name==='pro_profiles'&&write.update.$set?.[f.field]===true);
  assert.ok(f.writes.indexOf(userVerificationWrites[0])<failedProfileWriteIndex,`${channel}: simulated profile failure should happen after the user update`);
  assert.ok(f.writes.indexOf(userVerificationWrites[1])>failedProfileWriteIndex,`${channel}: the user rollback should happen after the failed profile write`);
  assert.deepEqual([f.user[f.field],f.user[f.field+'At'],f.user[f.field+'Destination']],[false,f.previousVerifiedAt,f.originalDestination],`${channel}: user verification must stay unchanged`);
  assert.deepEqual([f.profile[f.field],f.profile[f.field+'At'],f.profile[f.field+'Destination']],[false,f.previousVerifiedAt,f.originalDestination],`${channel}: failed profile write must leave profile unchanged`);

  const recovered=await f.post({channel,action:'confirm',code});
  assert.equal(recovered.status,200,`${channel}: retry should complete verification`);
  assert.equal(f.user[f.field],true);
  assert.equal(f.user[f.field+'Destination'],f.destination);
  assert.equal(f.profile[f.field],true);
  assert.equal(f.profile[f.field+'Destination'],f.destination);
  assert.equal(f.user[f.field+'At'].getTime(),f.profile[f.field+'At'].getTime(),`${channel}: both records should use the same verification timestamp`);
  assert.equal(f.records.get(f.challengeId).state,'used');
  assert.equal(f.records.get(f.challengeId).hash,undefined,`${channel}: completed verification must erase the code hash`);

  const writesAfterSuccess=f.writes.length;
  const reused=await f.post({channel,action:'confirm',code});
  assert.notEqual(reused.status,200,`${channel}: a consumed code cannot verify twice`);
  assert.equal(f.writes.length,writesAfterSuccess,`${channel}: reusing a consumed code must not update either profile`);
  assert.equal(f.sentMessages.length,1,`${channel}: retrying confirmation must not send another code`);
  }
 }
});

test('concurrent professional email confirmations update the account and profile only once',async()=>{
 const f=await professionalFixture('email',{simultaneousChallengeReads:2});
 const issued=await f.post({channel:'email',action:'send'});
 assert.equal(issued.status,200,'the mocked email provider should accept the challenge');
 const code=f.sentMessages[0].body.match(/\b(\d{6})\b/)?.[1];
 assert.ok(code,'the mocked sender should capture the confirmation code');

 const responses=await Promise.all([
  f.post({channel:'email',action:'confirm',code}),
  f.post({channel:'email',action:'confirm',code}),
 ]);
 assert.equal(responses.filter(response=>response.status===200).length,1,'exactly one concurrent confirmation should succeed');
 assert.equal(f.writes.filter(write=>write.name==='users'&&write.update.$set?.verifiedEmail===true).length,1,'the account should be updated once');
 assert.equal(f.writes.filter(write=>write.name==='pro_profiles'&&write.update.$set?.verifiedEmail===true).length,1,'the professional profile should be updated once');
 assert.equal(f.user.verifiedEmail,true);
 assert.equal(f.profile.verifiedEmail,true);
 assert.equal(f.user.verifiedEmailDestination,f.destination);
 assert.equal(f.profile.verifiedEmailDestination,f.destination);
 assert.equal(f.user.verifiedEmailAt.getTime(),f.profile.verifiedEmailAt.getTime());
 assert.equal(f.records.get(f.challengeId).state,'used');
});

async function clientPhoneFixture({failProfilePhoneWrites=0,failProfilePhoneRollbacks=0,failUserPhoneWrite=false,changeAccountBeforeUserWrite=false,loseVerificationClaim=false,previous=null,simultaneousReads=0,expireDuring=''}={}){
 const secret='fixture-secret',originalPhone='+14155550123',requestedPhone='+14155550124';
 const previousVerifiedPhoneAt=new Date('2024-01-01T00:00:00.000Z');
 const user={_id:'client-user-doc',id:'client-u',role:'client',email:'client@example.test',tokenVersion:3,status:'active',phone:originalPhone,verifiedPhone:false,verifiedPhoneAt:previousVerifiedPhoneAt,verifiedPhoneDestination:originalPhone};
 const actor={...user},profile={_id:'client-profile-doc',id:'client-p',userId:user.id,phone:originalPhone};
 const challengeId='client:client-u:phone';
 const records=new Map(previous?[[challengeId,{...structuredClone(previous),_id:challengeId}]]:[]),writes=[],sentMessages=[];
 let clockNow=Date.now();
 class FixtureDate extends Date{
  static now(){return clockNow;}
  constructor(...args){super(...(args.length?args:[clockNow]));}
 }
 let verificationReads=0,releaseVerificationReads;
 const verificationReadBarrier=simultaneousReads?new Promise(resolve=>{releaseVerificationReads=resolve;}):null;
 const matches=(query,document)=>Object.entries(query).every(([key,expected])=>{
  const actual=document?.[key];
  if(expected&&typeof expected==='object'&&!Array.isArray(expected)){
   if('$ne'in expected)return actual!==expected.$ne;
   if('$gt'in expected)return actual>expected.$gt;
  }
  return actual===expected;
 });
 const D={collection:n=>({
  findOne:async query=>{
   if(n==='users')return matches(query,user)?user:null;
   if(n==='client_profiles')return matches(query,profile)?{...profile}:null;
   if(n==='account_verifications'){
    const snapshot=records.get(query._id);
    if(verificationReadBarrier){
     verificationReads++;
     if(verificationReads===simultaneousReads)releaseVerificationReads();
     await verificationReadBarrier;
    }
    return snapshot?structuredClone(snapshot):null;
   }
   return null;
  },
  insertOne:async document=>{
   if(records.has(document._id))throw Object.assign(Error('duplicate verification id'),{code:11000});
   records.set(document._id,structuredClone(document));
   return {insertedId:document._id};
  },
  updateOne:async(query,update)=>{
   if(n==='users'&&changeAccountBeforeUserWrite&&update.$set?.verifiedPhone===true){
    user.tokenVersion++;
   }
   const document=n==='account_verifications'?records.get(query._id):n==='users'?user:n==='client_profiles'?profile:null;
   if(!matches(query,document))return {matchedCount:0};
   writes.push({n,q:query,v:update});
    if(n==='client_profiles'&&failProfilePhoneWrites>0&&update.$set?.phone===requestedPhone){failProfilePhoneWrites--;throw new Error('simulated client profile write failure');}
    if(n==='client_profiles'&&failProfilePhoneRollbacks>0&&update.$set?.phone===originalPhone){failProfilePhoneRollbacks--;throw new Error('simulated client profile rollback failure');}
    if(n==='users'&&failUserPhoneWrite&&update.$set?.verifiedPhone===true)throw new Error('simulated user write failure');
    if(n==='account_verifications'&&loseVerificationClaim&&update.$set?.state==='used'){document.state='used';delete document.hash;return {matchedCount:0};}
   if(update.$set)Object.assign(document,update.$set);
   if(update.$unset)for(const key of Object.keys(update.$unset))delete document[key];
    if(expireDuring==='profile-write'&&n==='client_profiles'&&update.$set?.phone===requestedPhone)clockNow=new Date(records.get(challengeId).expiresAt).getTime()+1;
    if(expireDuring==='claim'&&n==='account_verifications'&&update.$set?.state==='used')clockNow=new Date(document.expiresAt).getTime()+1;
   return {matchedCount:1};
  }
 })};
  const ctx=vm.createContext({Date:FixtureDate,Response,process:{env:{JWT_SECRET:secret}}});
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>Response.json(body,{status})},'@/lib/jwt':{getUserFromRequest:async()=>actor},'@/lib/document-workflow.mjs':{uniqueIdentity},'@/lib/core-integrity.mjs':{uniqueProfile},'@/lib/account-verification.mjs':av,'@/lib/email':{sendEmail:async()=>{throw Error('email provider must not run');}},'@/lib/sms':{sendSms:async message=>{sentMessages.push(message);return {status:'sent',sid:'mock-sms-message'};}}};
 const route=new vm.SourceTextModule(await readFile(new URL('../app/api/auth/verification/route.js',import.meta.url),'utf8'),{context:ctx});
 await route.link(specifier=>new vm.SyntheticModule(Object.keys(deps[specifier]),function(){for(const [key,value] of Object.entries(deps[specifier]))this.setExport(key,value);},{context:ctx}));
 await route.evaluate();
 const post=body=>route.namespace.POST({json:async()=>body});
  return {user,profile,writes,sentMessages,records,post,requestedPhone,originalPhone,challengeId,previousVerifiedPhoneAt};
}

async function clientEmailFixture(){
 const secret='client-email-fixture-secret';
 const previousVerifiedEmailAt=new Date('2024-01-01T00:00:00.000Z');
 const previousVerifiedPhoneAt=new Date('2024-02-01T00:00:00.000Z');
 const user={_id:'client-email-user-doc',id:'client-email-user',role:'client',email:'client-email@example.test',tokenVersion:5,status:'active',name:'Client Email',phone:'+14155550123',verifiedEmail:false,verifiedEmailAt:previousVerifiedEmailAt,verifiedEmailDestination:'previous@example.test',verifiedPhone:true,verifiedPhoneAt:previousVerifiedPhoneAt,verifiedPhoneDestination:'+14155550123'};
 const actor={...user},profile={_id:'client-email-profile-doc',id:'client-email-profile',userId:user.id,phone:user.phone};
 const records=new Map(),writes=[],sentMessages=[],challengeId='client:client-email-user:email';
 const matches=(query,document)=>Object.entries(query).every(([key,expected])=>{
  const actual=document?.[key];
  if(expected&&typeof expected==='object'&&!Array.isArray(expected)){
   if('$ne'in expected)return actual!==expected.$ne;
   if('$gt'in expected)return actual>expected.$gt;
  }
  return expected===null?actual==null:actual===expected;
 });
 const D={collection:name=>({
  findOne:async query=>{
   if(name==='users')return matches(query,user)?user:null;
   if(name==='client_profiles')return matches(query,profile)?{...profile}:null;
   if(name==='account_verifications'){
    const record=records.get(query._id);
    return record&&matches(query,record)?structuredClone(record):null;
   }
   return null;
  },
  insertOne:async document=>{
   if(records.has(document._id))throw Object.assign(Error('duplicate verification id'),{code:11000});
   records.set(document._id,structuredClone(document));
   return {insertedId:document._id};
  },
  updateOne:async(query,update)=>{
   const document=name==='users'?user:name==='client_profiles'?profile:name==='account_verifications'?records.get(query._id):null;
   if(!matches(query,document))return {matchedCount:0};
   writes.push({name,query,update});
   if(update.$set)Object.assign(document,update.$set);
   if(update.$unset)for(const key of Object.keys(update.$unset))delete document[key];
   return {matchedCount:1};
  },
 })};
 const ctx=vm.createContext({Date,Response,process:{env:{JWT_SECRET:secret}}});
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>Response.json(body,{status})},'@/lib/jwt':{getUserFromRequest:async()=>actor},'@/lib/document-workflow.mjs':{uniqueIdentity},'@/lib/core-integrity.mjs':{uniqueProfile},'@/lib/account-verification.mjs':av,'@/lib/email':{sendEmail:async message=>{sentMessages.push(message);return {status:'sent',msgId:'mock-client-email-message'};}},'@/lib/sms':{sendSms:async()=>{throw Error('SMS provider must not run for email verification');}}};
 const route=new vm.SourceTextModule(await readFile(new URL('../app/api/auth/verification/route.js',import.meta.url),'utf8'),{context:ctx});
 await route.link(specifier=>new vm.SyntheticModule(Object.keys(deps[specifier]),function(){for(const [key,value] of Object.entries(deps[specifier]))this.setExport(key,value);},{context:ctx}));
 await route.evaluate();
 const post=body=>route.namespace.POST({json:async()=>body});
 return {user,profile,writes,sentMessages,records,post,challengeId,previousVerifiedEmailAt,previousVerifiedPhoneAt};
}

test('client email code confirms only email verification and cannot be reused',async()=>{
 const f=await clientEmailFixture(),before=structuredClone(f.user);
 const issued=await f.post({channel:'email',action:'send'});
 assert.equal(issued.status,200,'the mocked email provider should accept the challenge');
 assert.equal(f.sentMessages.length,1,'the route should send one email challenge');
 assert.equal(f.sentMessages[0].to,before.email,'the challenge should go to the client account email');
 const code=f.sentMessages[0].body.match(/\b(\d{6})\b/)?.[1];
 assert.ok(code,'the mocked email provider should capture the confirmation code');
 assert.equal(f.records.get(f.challengeId).state,'ready','the sent challenge should be ready for confirmation');

 const confirmed=await f.post({channel:'email',action:'confirm',code});
 assert.equal(confirmed.status,200);
 assert.equal(f.user.verifiedEmail,true);
 assert.equal(f.user.verifiedEmailDestination,before.email);
 assert.ok(f.user.verifiedEmailAt instanceof Date);
 assert.ok(f.user.verifiedEmailAt.getTime()>f.previousVerifiedEmailAt.getTime());
 assert.deepEqual(
  Object.keys(f.writes.find(write=>write.name==='users').update.$set).sort(),
  ['verifiedEmail','verifiedEmailAt','verifiedEmailDestination'],
  'confirmation should update only the client email verification fields',
 );
 assert.equal(f.writes.filter(write=>write.name==='client_profiles').length,0,'client email confirmation must not write a profile');
 assert.deepEqual(
  [f.user.email,f.user.phone,f.user.verifiedPhone,f.user.verifiedPhoneAt,f.user.verifiedPhoneDestination,f.user.name],
  [before.email,before.phone,before.verifiedPhone,f.previousVerifiedPhoneAt,before.verifiedPhoneDestination,before.name],
  'email confirmation must leave account identity, phone, and unrelated data unchanged',
 );
 assert.equal(f.records.get(f.challengeId).state,'used');
 assert.equal(f.records.get(f.challengeId).hash,undefined,'successful confirmation must erase the code hash');

 const writesAfterSuccess=f.writes.length;
 const reused=await f.post({channel:'email',action:'confirm',code});
 assert.notEqual(reused.status,200,'a consumed client email code must be rejected');
 assert.equal(f.writes.length,writesAfterSuccess,'reusing the code must not cause any further writes');
 assert.equal(f.sentMessages.length,1,'confirming or reusing a code must not send another email');
});

test('client phone challenge is rejected after email or token version changes without updating either phone',async()=>{
 for(const changedField of ['email','tokenVersion']){
  const f=await clientPhoneFixture();
  const issued=await f.post({channel:'phone',action:'send',phone:f.requestedPhone});
  assert.equal(issued.status,200,`${changedField}: challenge should be issued`);
  assert.equal(f.sentMessages.length,1,`${changedField}: only the mocked SMS sender should receive the code`);
  const code=f.sentMessages[0].body.match(/\b(\d{6})\b/)?.[1];
  assert.ok(code,`${changedField}: mocked sender should capture the challenge code`);
  assert.equal(f.records.get('client:client-u:phone').state,'ready',`${changedField}: challenge should be ready for confirmation`);

  f.user[changedField]=changedField==='email'?'changed@example.test':f.user.tokenVersion+1;
  const confirmed=await f.post({channel:'phone',action:'confirm',code});
  assert.equal(confirmed.status,401,`${changedField}: changed account must be rejected`);
  assert.equal(f.user.phone,f.originalPhone,`${changedField}: user phone must remain unchanged`);
  assert.equal(f.profile.phone,f.originalPhone,`${changedField}: client profile phone must remain unchanged`);
  assert.equal(f.user.verifiedPhone,false,`${changedField}: user phone verification must remain unchanged`);
  assert.equal(f.writes.some(write=>write.n==='users'||write.n==='client_profiles'),false,`${changedField}: rejection must not write either phone document`);
 }
});

test('client phone verification updates the profile before confirming the user',async()=>{
 const f=await clientPhoneFixture();
 const issued=await f.post({channel:'phone',action:'send',phone:f.requestedPhone});
 assert.equal(issued.status,200);
 const code=f.sentMessages[0].body.match(/\b(\d{6})\b/)?.[1];
 assert.ok(code);
 const confirmed=await f.post({channel:'phone',action:'confirm',code});
 assert.equal(confirmed.status,200);
 assert.equal(f.user.phone,f.requestedPhone);
 assert.equal(f.user.verifiedPhone,true);
 assert.equal(f.profile.phone,f.requestedPhone);
 assert.deepEqual(f.writes.filter(write=>['client_profiles','users'].includes(write.n)).map(write=>write.n),[
  'client_profiles',
  'users',
 ]);
});

test('client phone confirmation reports possible account mismatch when profile rollback fails',async()=>{
 for(const failureMode of ['account-rejected','user-write-failed']){
  const f=await clientPhoneFixture({
   changeAccountBeforeUserWrite:failureMode==='account-rejected',
   failUserPhoneWrite:failureMode==='user-write-failed',
   failProfilePhoneRollbacks:1,
  });
  const issued=await f.post({channel:'phone',action:'send',phone:f.requestedPhone});
  assert.equal(issued.status,200,`${failureMode}: challenge should be issued`);
  const code=f.sentMessages[0].body.match(/\b(\d{6})\b/)?.[1];
  assert.ok(code,`${failureMode}: mocked sender should capture the code`);

  const confirmed=await f.post({channel:'phone',action:'confirm',code});
  assert.equal(confirmed.status,500,`${failureMode}: failed rollback must never report success`);
  assert.match(
   (await confirmed.json()).error,
   /phone change was not completed.*profile may not match your account.*contact support before retrying/i,
   `${failureMode}: explain that the account records may differ and support is needed`,
  );
  assert.equal(f.user.phone,f.originalPhone,`${failureMode}: account phone must remain unchanged`);
  assert.equal(f.user.verifiedPhone,false,`${failureMode}: account must remain unverified`);
  assert.equal(f.profile.phone,f.requestedPhone,`${failureMode}: failed rollback should be represented in the fixture`);
  assert.notEqual(f.user.phone,f.profile.phone,`${failureMode}: test must exercise the mismatched-record state`);
 }
});

test('client phone confirmation rejects a challenge that expires during processing',async()=>{
 for(const expireDuring of ['profile-write','claim']){
  const f=await clientPhoneFixture({expireDuring});
  const issued=await f.post({channel:'phone',action:'send',phone:f.requestedPhone});
  assert.equal(issued.status,200);
  const code=f.sentMessages[0].body.match(/\b(\d{6})\b/)?.[1];
  assert.ok(code);

  const confirmed=await f.post({channel:'phone',action:'confirm',code});
  assert.notEqual(confirmed.status,200,`${expireDuring}: an expired challenge must not confirm`);
  assert.equal(f.user.phone,f.originalPhone,`${expireDuring}: the user phone must remain unchanged`);
  assert.deepEqual(
   [f.user.verifiedPhone,f.user.verifiedPhoneAt,f.user.verifiedPhoneDestination],
   [false,f.previousVerifiedPhoneAt,f.originalPhone],
   `${expireDuring}: user verification fields must remain unchanged`,
  );
  assert.equal(f.profile.phone,f.originalPhone,`${expireDuring}: the client profile phone must be restored`);
  assert.equal(f.writes.some(write=>write.n==='users'&&write.v.$set?.verifiedPhone===true),false,`${expireDuring}: no user verification write may occur`);
 }
});

test('client phone confirmation rejects an account change before the user write and restores the profile phone',async()=>{
 const f=await clientPhoneFixture({changeAccountBeforeUserWrite:true});
 const issued=await f.post({channel:'phone',action:'send',phone:f.requestedPhone});
 assert.equal(issued.status,200);
 const code=f.sentMessages[0].body.match(/\b(\d{6})\b/)?.[1];
 assert.ok(code);

 const confirmed=await f.post({channel:'phone',action:'confirm',code});
 assert.equal(confirmed.status,409,'the account change should invalidate the pending confirmation');
 assert.equal(f.user.phone,f.originalPhone,'the user phone must remain unchanged');
 assert.equal(f.profile.phone,f.originalPhone,'the client profile phone must be restored');
 assert.equal(f.user.verifiedPhone,false,'the user must remain unverified');
 assert.equal(f.user.tokenVersion,4,'the simulated concurrent account change should be retained');
 assert.equal(f.writes.some(write=>write.n==='users'&&write.v.$set?.verifiedPhone===true),false,'the stale account must not be updated');
 assert.deepEqual(f.writes.filter(write=>write.n==='client_profiles').map(write=>write.v.$set.phone),[
  f.requestedPhone,
  f.originalPhone,
 ],'the temporary profile phone update must be rolled back');
});

test('client phone profile is restored when another confirmation consumes the challenge',async()=>{
 const f=await clientPhoneFixture({loseVerificationClaim:true});
 const issued=await f.post({channel:'phone',action:'send',phone:f.requestedPhone});
 assert.equal(issued.status,200);
 const code=f.sentMessages[0].body.match(/\b(\d{6})\b/)?.[1];
 assert.ok(code);

 const confirmed=await f.post({channel:'phone',action:'confirm',code});
 assert.equal(confirmed.status,409);
 assert.equal(f.user.phone,f.originalPhone);
 assert.equal(f.user.verifiedPhone,false);
 assert.equal(f.profile.phone,f.originalPhone,'the stale attempt must roll back its temporary profile update');
 assert.equal(f.records.get(f.challengeId).state,'used','the concurrent challenge claim must remain intact');
 assert.equal(f.writes.filter(write=>write.n==='users').length,0,'the stale attempt must not update the user');
 assert.deepEqual(f.writes.filter(write=>write.n==='client_profiles').map(write=>write.v.$set.phone),[
  f.requestedPhone,
  f.originalPhone,
 ]);
});

test('client profile store outage leaves the code retryable until both records are saved',async()=>{
 const f=await clientPhoneFixture({failProfilePhoneWrites:1});
 const issued=await f.post({channel:'phone',action:'send',phone:f.requestedPhone});
 assert.equal(issued.status,200);
 const code=f.sentMessages[0].body.match(/\b(\d{6})\b/)?.[1];
 assert.ok(code);
 const failed=await f.post({channel:'phone',action:'confirm',code});
 assert.equal(failed.status,503);
 assert.match((await failed.json()).error,/code is still valid; retry with the same code/i);
 assert.equal(f.user.phone,f.originalPhone);
 assert.equal(f.user.verifiedPhone,false);
 assert.equal(f.profile.phone,f.originalPhone);
 assert.equal(f.records.get(f.challengeId).state,'ready','a failed profile save must not consume the challenge');
 assert.ok(f.records.get(f.challengeId).hash,'the retryable challenge must retain its code hash');
 assert.equal(f.writes.filter(write=>write.n==='users').length,0,'user must not be updated before the client profile save succeeds');

 const recovered=await f.post({channel:'phone',action:'confirm',code});
 assert.equal(recovered.status,200);
 assert.equal(f.user.phone,f.requestedPhone);
 assert.equal(f.user.verifiedPhone,true);
 assert.equal(f.profile.phone,f.requestedPhone);
 assert.equal(f.records.get(f.challengeId).state,'used');
 assert.equal(f.records.get(f.challengeId).hash,undefined,'successful verification must erase the code hash');
 assert.equal(f.sentMessages.length,1,'retrying confirmation must not send another SMS');

 const writesAfterSuccess=f.writes.length;
 const reused=await f.post({channel:'phone',action:'confirm',code});
 assert.notEqual(reused.status,200,'a successfully consumed code cannot verify twice');
 assert.equal(f.writes.length,writesAfterSuccess,'reusing a consumed code must not update either account record');
 assert.equal(f.user.verifiedPhone,true);
 assert.equal(f.profile.phone,f.requestedPhone);
});

test('client profile phone is restored when the user save fails',async()=>{
 const f=await clientPhoneFixture({failUserPhoneWrite:true});
 const issued=await f.post({channel:'phone',action:'send',phone:f.requestedPhone});
 assert.equal(issued.status,200);
 const code=f.sentMessages[0].body.match(/\b(\d{6})\b/)?.[1];
 assert.ok(code);
 const confirmed=await f.post({channel:'phone',action:'confirm',code});
 assert.equal(confirmed.status,500);
 assert.equal(f.user.phone,f.originalPhone);
 assert.equal(f.user.verifiedPhone,false);
 assert.equal(f.profile.phone,f.originalPhone);
 assert.deepEqual(f.writes.filter(write=>write.n==='client_profiles').map(write=>write.v.$set.phone),[
  f.requestedPhone,
  f.originalPhone,
 ]);
});

test('concurrent first phone-code requests create one challenge and send one SMS',async()=>{
 const requestCount=8,f=await clientPhoneFixture({simultaneousReads:requestCount});
 const responses=await Promise.all(Array.from({length:requestCount},()=>f.post({channel:'phone',action:'send',phone:f.requestedPhone})));
 const statuses=responses.map(response=>response.status);
 assert.equal(statuses.filter(status=>status===200).length,1,'only one request should claim the initial challenge');
 assert.equal(statuses.filter(status=>status===429).length,requestCount-1,'requests that lose the insert race should be told to retry');
 assert.equal(f.records.size,1,'all requests should share one challenge record');
 assert.equal(f.records.get(f.challengeId).state,'ready','the winning challenge should become active');
 assert.equal(f.records.get(f.challengeId).sendCount,1,'the initial hourly send count should be one');
 assert.equal(f.sentMessages.length,1,'losing requests must not call the SMS provider');
});

test('concurrent phone-code requests cannot exceed the hourly send limit',async()=>{
 const now=Date.now(),{record}=av.newChallenge('fixture-secret','client:client-u:phone','+14155550124',now-av.COOLDOWN_MS-1000);
 record.windowStart=now-15*60*1000;
 record.sendCount=av.MAX_SENDS-1;
 const f=await clientPhoneFixture({previous:record,simultaneousReads:2});
 const responses=await Promise.all(Array.from({length:2},()=>f.post({channel:'phone',action:'send',phone:f.requestedPhone})));
 assert.deepEqual(responses.map(response=>response.status).sort(),[200,429],'one concurrent request should reach the limit and the other should be rejected');
 assert.equal(f.records.get(f.challengeId).sendCount,av.MAX_SENDS,'the successful request should raise the count to, but not above, the limit');
 assert.equal(f.sentMessages.length,1,'the losing request must not call the SMS provider');

 const afterLimit=await f.post({channel:'phone',action:'send',phone:f.requestedPhone});
 assert.equal(afterLimit.status,429,'later requests in the same hour should be rate limited');
 assert.equal(f.records.get(f.challengeId).sendCount,av.MAX_SENDS,'rate-limited requests must not increase the hourly count');
 assert.equal(f.sentMessages.length,1,'rate-limited requests must not call the SMS provider');
});
