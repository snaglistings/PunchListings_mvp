import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {prepareJobLifecycle,recordJobLifecycle,recoverJobLifecycle,drainJobLifecycle} from '../lib/job-lifecycle-email.mjs';
const name=process.env.DB_NAME,uri=process.env.MONGO_URL;assert.equal(process.env.CONFIRM_ISOLATED_STAGING,'true');assert.match(name??'',/^policy_staging_[A-Za-z0-9_]+$/);assert.equal(uri,'mongodb://127.0.0.1:42491/'+name);
const client=new MongoClient(uri);await client.connect();const D=client.db(name+'_job_lifecycle');
try{
 const c={id:'c',role:'client',email:'c@example.invalid',verifiedEmail:true,emailPreferences:{'job-accepted':true,'job-completed':true,'review-request':true}},p={id:'u',role:'pro',email:'p@example.invalid',verifiedEmail:true,verifiedEmailAt:new Date(),verifiedEmailDestination:'p@example.invalid',emailPreferences:{'job-hired':true,'job-cancelled':true,'job-completed':true}};
 await D.collection('users').insertMany([c,p]);await D.collection('pro_profiles').insertOne({id:'p',userId:'u'});
 const j={id:'j',clientId:'c',status:'open',createdAt:new Date()};await D.collection('jobs').insertOne(j);
 const {events}=await prepareJobLifecycle(D,j,'hired','p');assert.equal(events.length,2);
 await D.collection('jobs').updateOne({_id:j._id},{$set:{status:'hired',assignedProId:'p',jobLifecycleEvents:events,jobLifecycleRevision:1,jobLifecyclePending:true}});
 const row=await D.collection('jobs').findOne({id:'j'});const interrupted={collection:n=>n==='jobs'?{find:q=>D.collection(n).find(q),updateOne:async()=>{throw Error('interrupt');}}:D.collection(n)};
 await assert.rejects(recordJobLifecycle(interrupted,row));await Promise.all([recoverJobLifecycle(D),recoverJobLifecycle(D)]);
 assert.equal(await D.collection('email_outbox').countDocuments({}),2);
 const sends=[],deliver=async({to},e)=>{sends.push([to,e.name]);return {status:'sent',mock:false,msgId:'fixture'}};
 await Promise.all([drainJobLifecycle(D,deliver),drainJobLifecycle(D,deliver)]);assert.deepEqual(sends.map(x=>x.join(':')).sort(),['c@example.invalid:job-accepted','p@example.invalid:job-hired']);
 assert.equal((await prepareJobLifecycle(D,row,'accepted','p')).events.length,0);
 const cancel=(await prepareJobLifecycle(D,row,'cancelled','p')).events;assert.equal(cancel.length,1);
 await D.collection('jobs').updateOne({_id:j._id},{$set:{status:'cancelled',jobLifecyclePending:true},$push:{jobLifecycleEvents:{$each:cancel}},$inc:{jobLifecycleRevision:1}});await recoverJobLifecycle(D);
 await D.collection('users').updateOne({id:'u'},{$set:{'emailPreferences.job-cancelled':false}});await drainJobLifecycle(D,deliver);assert.equal(sends.length,2);assert.equal(await D.collection('email_outbox').countDocuments({status:'skipped'}),1);
 console.log('PASS job lifecycle atomic intent, exact participant, repeated transitions, interrupted handoff, concurrent claim and opt-out');
}finally{try{await D.dropDatabase();}finally{await client.close();}}
