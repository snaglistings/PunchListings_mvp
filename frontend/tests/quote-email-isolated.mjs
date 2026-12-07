import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {recordQuoteEmail,recoverQuoteEmails,drainQuoteEmails,quoteDeliveryEnabled} from '../lib/quote-email.mjs';
import {quoteAcceptedIntent} from '../lib/document-workflow.mjs';
const name=process.env.DB_NAME,uri=process.env.MONGO_URL;
assert.equal(process.env.CONFIRM_ISOLATED_STAGING,'true');assert.match(name??'',/^policy_staging_[A-Za-z0-9_]+$/);assert.equal(uri,'mongodb://127.0.0.1:42491/'+name);
const client=new MongoClient(uri);await client.connect();const D=client.db(name+'_quote_email');
try{
 const c={_id:'c-doc',id:'c',role:'client'},u={_id:'u-doc',id:'u',role:'pro',email:'pro@example.invalid',verifiedEmail:true,verifiedEmailAt:new Date(),verifiedEmailDestination:'pro@example.invalid',emailPreferences:{'quote-accepted':true}},p={_id:'p-doc',id:'p',userId:'u'};
 await D.collection('users').insertMany([c,u]);await D.collection('pro_profiles').insertOne(p);
 const make=async id=>{const now=new Date(),q={_id:id,id,clientId:'c',proId:'p',status:'accepted',acceptedAt:now,acceptedBy:'c',acceptedByRole:'client',createdAt:now};q.quoteEmailIntent=await quoteAcceptedIntent(D,q,c,p,now);await D.collection('quotes').insertOne(q);return q;};
 const q=await make('q');const legacy={_id:'legacy',id:'legacy',clientId:'c',proId:'p',status:'accepted',acceptedAt:new Date()};await D.collection('quotes').insertOne(legacy);
 const interrupted={collection:n=>n==='quotes'?{findOne:k=>D.collection(n).findOne(k),updateOne:async()=>{throw Error('interrupted');}}:D.collection(n)};
 await assert.rejects(recordQuoteEmail(interrupted,q));let sends=0;const deliver=async()=>{sends++;return {status:'sent',mock:false,msgId:'fixture'};};
 await Promise.all(Array.from({length:6},()=>drainQuoteEmails(D,deliver)));assert.equal(sends,1);
 await Promise.all(Array.from({length:6},()=>recordQuoteEmail(D,q)));await drainQuoteEmails(D,deliver);assert.equal(sends,1);
 const q2=await make('q2');await recoverQuoteEmails(D);await D.collection('users').updateOne({_id:'u-doc'},{$set:{'emailPreferences.quote-accepted':false}});await drainQuoteEmails(D,deliver);assert.equal(sends,1);assert.equal((await D.collection('email_outbox').findOne({eventId:q2.id})).status,'skipped');
 const q3=await make('q3');await recoverQuoteEmails(D);await D.collection('pro_profiles').insertOne({_id:'duplicate',id:'p',userId:'other'});await drainQuoteEmails(D,deliver);assert.equal((await D.collection('email_outbox').findOne({eventId:q3.id})).status,'skipped');
 assert.equal(await D.collection('email_outbox').countDocuments({eventId:'legacy'}),0);assert.equal(quoteDeliveryEnabled({APP_ENV:'staging'}),false);
 console.log('PASS quote acceptance: bound recipients, interrupted handoff, concurrent single delivery, opt-out, duplicate profile and historical exclusion');
}finally{try{await D.dropDatabase();}finally{await client.close();}}
