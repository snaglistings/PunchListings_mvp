import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {recordAccountEmail,observeLowCredit,recordLowCreditEmail,drainAccountEmails,lowCreditThreshold,accountDeliveryEnabled} from '../lib/account-email.mjs';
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
 assert.equal(lowCreditThreshold({}),null);assert.equal(lowCreditThreshold({LOW_CREDIT_EMAIL_THRESHOLD:'5'}),5);assert.equal(lowCreditThreshold({LOW_CREDIT_EMAIL_THRESHOLD:'1.5'}),null);
 assert.equal(accountDeliveryEnabled({APP_ENV:'staging'}),false);
 console.log('PASS account welcome/reset intent, concurrent low-credit episodes, rearm after recovery, opt-out, no financial writes and production gate');
}finally{try{await D.dropDatabase();}finally{await client.close();}}
