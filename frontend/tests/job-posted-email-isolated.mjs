import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MongoClient} from 'mongodb';
import {jobPostedKey,recordJobPosted,recoverJobPosted,drainJobPosted,jobPostedDeliveryEnabled} from '../lib/job-posted-email.mjs';
const name=process.env.DB_NAME,uri=process.env.MONGO_URL;
assert.equal(process.env.CONFIRM_ISOLATED_STAGING,'true');assert.match(name??'',/^policy_staging_[A-Za-z0-9_]+$/);assert.equal(uri,'mongodb://127.0.0.1:42491/'+name);
const client=new MongoClient(uri);await client.connect();const D=client.db(name+'_job_email');
try{
 const make=async({opted=true,verified=true,legacy=false}={})=>{
  const id=randomUUID(),owner='u'+id,email=id+'@example.invalid';
  await D.collection('users').insertOne({id:owner,role:'client',status:'active',email,verifiedEmail:verified,emailPreferences:{'job-posted':opted}});
  const job={id,clientId:owner,createdAt:new Date(),...(legacy?{}:{jobPostedIntentVersion:1,jobPostedOwnerId:owner})};
  const ins=await D.collection('jobs').insertOne(job);return {...job,_id:ins.insertedId};
 };
 const first=await make(),key=jobPostedKey(first.id,first.clientId);
 const legacy=await make({legacy:true});
 await assert.rejects(recordJobPosted(D,legacy));assert.equal(await D.collection('email_outbox').countDocuments({}),0);
 const interrupted={collection:n=>n==='jobs'?{find:q=>D.collection(n).find(q),updateOne:async()=>{throw Error('lost acknowledgement');}}:D.collection(n)};
 await assert.rejects(recordJobPosted(interrupted,first));assert.equal(await D.collection('email_outbox').countDocuments({_id:key}),1);
 // Deliberately consume after outbox insert but before the source ack. The
 // source intent is already committed; the receipt cursor is not a send gate.
 assert.equal((await D.collection('jobs').findOne({_id:first._id})).jobPostedOutboxRecordedAt,undefined);
 let calls=0;const deliver=async()=>{calls++;return {status:'sent',mock:false,msgId:'synthetic-id'};};
 await Promise.all(Array.from({length:8},()=>drainJobPosted(D,deliver)));assert.equal(calls,1);
 assert.equal((await D.collection('email_outbox').findOne({_id:key})).status,'accepted');
 await Promise.all(Array.from({length:8},()=>recordJobPosted(D,first)));
 assert.equal(await D.collection('email_outbox').countDocuments({_id:key}),1);
 assert.ok((await D.collection('jobs').findOne({_id:first._id})).jobPostedOutboxRecordedAt instanceof Date);
 await drainJobPosted(D,deliver);assert.equal(calls,1);
 assert.equal((await D.collection('email_outbox').findOne({_id:key})).status,'accepted');
 for(const opts of [{opted:false},{verified:false}]){const j=await make(opts);await recoverJobPosted(D);await drainJobPosted(D,deliver);assert.equal((await D.collection('email_outbox').findOne({_id:jobPostedKey(j.id,j.clientId)})).status,'skipped');}
 const moved=await make();await recordJobPosted(D,moved);await D.collection('jobs').updateOne({_id:moved._id},{$set:{clientId:'different'}});
 await drainJobPosted(D,deliver);assert.equal((await D.collection('email_outbox').findOne({_id:jobPostedKey(moved.id,moved.clientId)})).status,'skipped');
 const uncertain=await make();await recordJobPosted(D,uncertain);await drainJobPosted(D,async()=>{calls++;throw Error('unknown');});
 await drainJobPosted(D,deliver);assert.equal(calls,2);assert.equal((await D.collection('email_outbox').findOne({_id:jobPostedKey(uncertain.id,uncertain.clientId)})).status,'uncertain');
 assert.equal(await D.collection('email_outbox').countDocuments({eventId:legacy.id}),0);
 assert.equal(jobPostedDeliveryEnabled({APP_ENV:'staging',NODE_ENV:'production',TRANSACTIONAL_EMAIL_ENABLED:'true',JOB_POSTED_EMAIL_ENABLED:'true',RESEND_API_KEY:'fixture',RESEND_FROM_EMAIL:'test@example.invalid',APP_ORIGIN:'https://example.invalid'}),false);
 const conflict=await make();await recordJobPosted(D,conflict);await D.collection('jobs').updateOne({_id:conflict._id},{$set:{jobPostedOutboxId:'conflicting-event'}});
 await drainJobPosted(D,deliver);assert.equal(calls,2);assert.equal((await D.collection('email_outbox').findOne({_id:jobPostedKey(conflict.id,conflict.clientId)})).status,'skipped');
 console.log('PASS job-posted intent recovery, pre-ack consumption, concurrent claim, opt-in/current owner, legacy exclusion and uncertain delivery');
}finally{try{await D.dropDatabase();}finally{await client.close();}}
