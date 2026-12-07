import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {lifecycleIntent,recordLifecycleEmails,recoverLifecycleEmails,drainLifecycleEmails,explicitAppointmentStart,resolveLifecycleRecipient,lifecycleDeliveryEnabled} from '../lib/lifecycle-email.mjs';
const name=process.env.DB_NAME,uri=process.env.MONGO_URL;
assert.equal(process.env.CONFIRM_ISOLATED_STAGING,'true');assert.match(name??'',/^policy_staging_[A-Za-z0-9_]+$/);assert.equal(uri,'mongodb://127.0.0.1:42491/'+name);
const client=new MongoClient(uri);await client.connect();const D=client.db(name+'_lifecycle');
try{
 const prefs=Object.fromEntries(['job-completed','review-request','job-hired','job-cancelled','appointment-confirmed','appointment-reminder'].map(k=>[k,true]));
 await D.collection('users').insertMany([{_id:'c-doc',id:'c',role:'client',email:'c@example.invalid',verifiedEmail:true,emailPreferences:prefs},{_id:'u-doc',id:'u',role:'pro',email:'u@example.invalid',verifiedEmail:true,verifiedEmailAt:new Date(),verifiedEmailDestination:'u@example.invalid',emailPreferences:prefs}]);
 await D.collection('pro_profiles').insertOne({_id:'p-doc',id:'p',userId:'u'});
 const j={_id:'j-doc',id:'j',clientId:'c',assignedProId:'p',status:'completed'};
 j.lifecycleEmailIntent=await lifecycleIntent(D,'jobs',j,'completed');j.lifecycleEmailPending=true;await D.collection('jobs').insertOne(j);
 const interrupted={collection:n=>n==='jobs'?{findOne:q=>D.collection(n).findOne(q),updateOne:async()=>{throw Error('interrupted');}}:D.collection(n)};
 await assert.rejects(recordLifecycleEmails(interrupted,'jobs',j));
 let sends=[];const deliver=async({to},row)=>{sends.push([to,row.name]);return {status:'sent',mock:false,msgId:'fixture'};};
 await Promise.all(Array.from({length:6},()=>drainLifecycleEmails(D,deliver)));assert.equal(sends.length,3);assert.equal(sends.filter(x=>x[1]==='review-request').length,1);
 await recoverLifecycleEmails(D);await drainLifecycleEmails(D,deliver);assert.equal(sends.length,3);
 const hire={_id:'h-doc',id:'h',clientId:'c',assignedProId:'p',status:'accepted'};
 hire.lifecycleEmailIntent=await lifecycleIntent(D,'jobs',hire,'accepted');hire.lifecycleEmailPending=true;
 assert.equal((await lifecycleIntent(D,'jobs',hire,'hired')).revision,hire.lifecycleEmailIntent.revision);
 await D.collection('jobs').insertOne(hire);await recoverLifecycleEmails(D);
 await D.collection('jobs').updateOne({_id:hire._id},{$set:{status:'cancelled'}});await drainLifecycleEmails(D,deliver);assert.equal(sends.length,3);
 const now=new Date(),start=new Date(+now+3600000),date=start.toISOString().slice(0,10),time=start.toISOString().slice(11,16),explicit=explicitAppointmentStart(date,time,date+'T'+time+':00Z');assert.ok(explicit);assert.equal(explicitAppointmentStart(date,time,date+'T'+time+':00'),null);
 const a={_id:'a-doc',id:'a',clientId:'c',proId:'p',date,startTime:time,endTime:'23:59',status:'confirmed'};
 a.lifecycleEmailIntent=await lifecycleIntent(D,'appointments',a,'confirmed',now,explicit);a.lifecycleEmailPending=true;await D.collection('appointments').insertOne(a);await recoverLifecycleEmails(D);
 await D.collection('users').updateOne({_id:'u-doc'},{$set:{'emailPreferences.appointment-confirmed':false}});
 await drainLifecycleEmails(D,deliver,{limit:20});assert.equal(sends.filter(x=>x[1]==='appointment-confirmed').length,1);assert.equal(sends.filter(x=>x[1]==='appointment-reminder').length,2);
 const a2={...a,_id:'a2-doc',id:'a2'};a2.lifecycleEmailIntent=await lifecycleIntent(D,'appointments',a2,'confirmed',now,new Date(+now+3*86400000));await D.collection('appointments').insertOne(a2);await recoverLifecycleEmails(D);
 const future=await D.collection('email_outbox').findOne({eventId:'a2',name:'appointment-reminder'});assert.ok(future.nextAt>now);assert.equal(await resolveLifecycleRecipient(D,future,now),null);
 await D.collection('appointments').updateOne({_id:'a2-doc'},{$set:{status:'cancelled'}});assert.equal(await resolveLifecycleRecipient(D,future,new Date(+now+2*86400000+1000)),null);
 await D.collection('jobs').insertOne({_id:'legacy',id:'legacy',status:'completed',clientId:'c',assignedProId:'p'});await recoverLifecycleEmails(D);assert.equal(await D.collection('email_outbox').countDocuments({eventId:'legacy'}),0);

 // Recovery of expired claims must never invoke the provider; live leases remain untouched.
 const review=await D.collection('email_outbox').findOne({name:'review-request',eventId:'j'});
 assert.ok(review);
 const expired={_id:'expired-lease-fixture',name:'review-request',lifecycleEventVersion:1,status:'working',attempts:1,lease:'expired',leaseUntil:new Date(Date.now()-1000)};
 const live={...expired,_id:'live-lease-fixture',lease:'live',leaseUntil:new Date(Date.now()+86400000)};
 await D.collection('email_outbox').insertMany([expired,live]);
 const sendCount=sends.length;
 await Promise.all([drainLifecycleEmails(D,deliver),drainLifecycleEmails(D,deliver)]);
 const held=await D.collection('email_outbox').findOne({_id:expired._id});
 assert.equal(held.status,'uncertain');assert.equal(held.lease,undefined);assert.equal(held.leaseUntil,undefined);assert.equal(held.attempts,1);
 const active=await D.collection('email_outbox').findOne({_id:live._id});
 assert.equal(active.status,'working');assert.equal(active.lease,'live');
 await drainLifecycleEmails(D,deliver);assert.equal(sends.length,sendCount);
 assert.equal(lifecycleDeliveryEnabled({APP_ENV:'staging'}),false);console.log('PASS lifecycle completion/review request, hire deduplication, cancellation suppression, appointment confirmation/reminder, opt-out and legacy exclusion');
}finally{try{await D.dropDatabase();}finally{await client.close();}}
