import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {recordFailedAttempt,clearFailedAttempts} from '../lib/auth-security.js';
import {recordAccountEmail,recordLockoutEmail,recoverLockoutEmails,observeLowCredit,recordLowCreditEmail,drainAccountEmails,lowCreditThreshold,accountDeliveryEnabled} from '../lib/account-email.mjs';
const name=process.env.DB_NAME,uri=process.env.MONGO_URL;
assert.equal(process.env.CONFIRM_ISOLATED_STAGING,'true');assert.match(name??'',/^policy_staging_[A-Za-z0-9_]+$/);assert.equal(uri,'mongodb://127.0.0.1:42491/'+name);
const client=new MongoClient(uri);await client.connect();const D=client.db(name+'_account_email');
try{
 const now=new Date(),u={_id:'u-doc',id:'u',role:'pro',email:'u@example.invalid',verifiedEmail:true,verifiedEmailAt:now,verifiedEmailDestination:'u@example.invalid',emailPreferences:{'low-credit-balance':true},welcomeEmailIntent:{version:1,revision:'u',role:'pro',at:now,destination:'u@example.invalid'},welcomeEmailPending:true};
 const p={_id:'p-doc',id:'p',userId:'u',credits:4};await D.collection('users').insertOne(u);await D.collection('pro_profiles').insertOne(p);
 const interrupted={collection:n=>n==='users'?{findOne:q=>D.collection(n).findOne(q),updateOne:async()=>{throw Error('interrupted');}}:D.collection(n)};
 await assert.rejects(recordAccountEmail(interrupted,u,'welcome'));
 let calls=[];const deliver=async(_,row)=>{calls.push(row.name);return {status:'sent',mock:false,msgId:'fixture'};};
 await Promise.all(Array.from({length:8},()=>drainAccountEmails(D,deliver,5)));assert.deepEqual(calls,['welcome-pro']);
 await recordAccountEmail(D,u,'welcome');await drainAccountEmails(D,deliver,5);assert.equal(calls.length,1);
 const races=await Promise.all(Array.from({length:8},()=>observeLowCredit(D,p,5)));assert.equal(races.filter(Boolean).length,1);
 await Promise.all(Array.from({length:8},()=>recordLowCreditEmail(D,p,5)));await Promise.all(Array.from({length:8},()=>drainAccountEmails(D,deliver,5)));assert.equal(calls.filter(n=>n==='low-credit-balance').length,1);
 assert.equal(await observeLowCredit(D,p,5),false);assert.equal((await D.collection('pro_profiles').findOne({_id:p._id})).credits,4);
 await D.collection('pro_profiles').updateOne({_id:p._id},{$set:{credits:10}});assert.equal(await observeLowCredit(D,p,5),true);
 await D.collection('pro_profiles').updateOne({_id:p._id},{$set:{credits:4}});assert.equal(await observeLowCredit(D,p,5),true);await recordLowCreditEmail(D,p,5);
 await D.collection('users').updateOne({_id:u._id},{$set:{'emailPreferences.low-credit-balance':false}});await drainAccountEmails(D,deliver,5);assert.equal(calls.length,2);
 await D.collection('users').updateOne({_id:u._id},{$set:{tokenVersion:1,passwordChangedAt:now,securityEmailPending:true,securityEmailIntent:{version:1,revision:'1',at:now,destination:u.email,role:'pro'}}});
 await recordAccountEmail(D,u,'security');await drainAccountEmails(D,deliver,5);assert.deepEqual(calls,['welcome-pro','low-credit-balance','security-alert']);
 const account=await D.collection('users').findOne({_id:u._id});
 const clock=new Date();
 await Promise.all(Array.from({length:12},()=>recordFailedAttempt(D,'fixture-ip-1',account,clock)));
 await Promise.all(Array.from({length:8},()=>recordFailedAttempt(D,'fixture-ip-2',account,clock)));
 const attempts=await D.collection('login_attempts').find({}).toArray();assert.equal(attempts.length,2);assert.ok(attempts.every(x=>x.failedCount===5&&x.lockoutEmailPending));
 await clearFailedAttempts(D,'fixture-ip-1');assert.equal((await D.collection('login_attempts').findOne({identifier:'fixture-ip-1'})).lockoutEmailPending,true);
 const cut={collection:n=>n==='login_attempts'?{findOne:q=>D.collection(n).findOne(q),updateOne:async()=>{throw Error('interrupted');}}:D.collection(n)};
 await assert.rejects(recordLockoutEmail(cut,attempts[0],clock));
 await Promise.all(Array.from({length:6},()=>recoverLockoutEmails(D,10,clock)));await Promise.all(Array.from({length:6},()=>drainAccountEmails(D,deliver,5)));assert.equal(calls.filter(x=>x==='login-lockout').length,1);
 await D.collection('users').updateOne({_id:u._id},{$set:{status:'active',approvalEmailIntent:{version:1,revision:'approval-1',at:clock,role:'pro',destination:u.email,approvedBy:'admin',profileId:p.id,profileDocumentId:p._id,tokenVersion:1},approvalEmailPending:true}});
 await Promise.all(Array.from({length:6},()=>recordAccountEmail(D,u,'approval')));await drainAccountEmails(D,deliver,5);assert.equal(calls.filter(x=>x==='pro-approved').length,1);
 // A stale in-flight lease is quarantined, not automatically sent again.
 const col=D.collection('email_outbox'),accepted=await col.findOne({name:'login-lockout',status:'accepted'});assert.ok(accepted);
 await col.updateOne({_id:accepted._id},{$set:{status:'working',lease:'expired-fixture',leaseUntil:new Date(Date.now()-1000)},$unset:{providerId:1}});
 const before=calls.length;await drainAccountEmails(D,deliver,5);await drainAccountEmails(D,deliver,5);
 assert.equal((await col.findOne({_id:accepted._id})).status,'uncertain');assert.equal(calls.length,before);
 // A changed credential revision makes an already queued approval ineligible.
 await D.collection('users').updateOne({_id:u._id},{$set:{approvalEmailIntent:{version:1,revision:'approval-stale',at:clock,role:'pro',destination:u.email,approvedBy:'admin',profileId:p.id,profileDocumentId:p._id,tokenVersion:1},approvalEmailPending:true}});
 await recordAccountEmail(D,u,'approval');
 await D.collection('users').updateOne({_id:u._id},{$inc:{tokenVersion:1}});
 await drainAccountEmails(D,deliver,5);assert.equal(calls.filter(x=>x==='pro-approved').length,1);
 assert.equal((await col.findOne({name:'pro-approved',revision:'approval-stale'})).status,'skipped');
 assert.equal(lowCreditThreshold({}),null);assert.equal(lowCreditThreshold({LOW_CREDIT_EMAIL_THRESHOLD:'5'}),5);assert.equal(lowCreditThreshold({LOW_CREDIT_EMAIL_THRESHOLD:'1.5'}),null);
 assert.equal(accountDeliveryEnabled({APP_ENV:'staging'}),false);
 console.log('PASS account welcome/reset/approval, durable lockout concurrency and interrupted recovery, cross-IP window dedup, low-credit episodes, opt-out and no financial writes');
}finally{try{await D.dropDatabase();}finally{await client.close();}}
