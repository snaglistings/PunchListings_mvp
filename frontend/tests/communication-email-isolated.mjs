import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {quoteReceivedIntent,messageEmailIntent,matchEmailIntent,recordCommunicationEmail,recoverCommunicationEmails,drainCommunicationEmails,communicationDeliveryEnabled} from '../lib/communication-email.mjs';
const name=process.env.DB_NAME,uri=process.env.MONGO_URL;
assert.equal(process.env.CONFIRM_ISOLATED_STAGING,'true');assert.match(name??'',/^policy_staging_[A-Za-z0-9_]+$/);assert.equal(uri,'mongodb://127.0.0.1:42491/'+name);
const client=new MongoClient(uri);await client.connect();const D=client.db(name+'_communication');
try{
 const now=new Date(),prefs={'quote-received':true,'new-message':true,'job-match':true};
 const c={_id:'c-doc',id:'c',role:'client',email:'c@example.invalid',verifiedEmail:true,emailPreferences:prefs},u={_id:'u-doc',id:'u',role:'pro',email:'u@example.invalid',verifiedEmail:true,verifiedEmailAt:now,verifiedEmailDestination:'u@example.invalid',emailPreferences:prefs},p={_id:'p-doc',id:'p',userId:'u',leadPurchaseGrants:{attempt:{claimId:'claim',state:'accepted'}}};
 await D.collection('users').insertMany([c,u]);await D.collection('pro_profiles').insertOne(p);
 const q={_id:'q-doc',id:'q',clientId:'c',proId:'p',status:'draft',dashboardDeliveredAt:now};q.communicationEmailIntent=await quoteReceivedIntent(D,q,c,p,now);await D.collection('quotes').insertOne(q);
 const room={_id:'r-doc',id:'r',participants:['c','u'],leadId:null};await D.collection('chat_rooms').insertOne(room);
 const msg={_id:'m-doc',id:'m',roomId:'r',senderId:'c',senderRole:'client',readBy:['c'],communicationEmailIntent:messageEmailIntent(room,c,u,now)};await D.collection('chat_messages').insertOne(msg);
 const l={_id:'l-doc',id:'l',revealedBy:['p'],leadPurchaseSlots:{claim:{attempt:'attempt',state:'committed',proId:'p',mode:'auto'}}};await D.collection('leads').insertOne(l);
 const claim={_id:'claim',state:'completed',mode:'auto',attempt:'attempt',leadId:'l',proId:'p',userId:'u',emailMatchUserDocumentId:'u-doc',leadRecordId:'l-doc',profileRecordId:'p-doc'};claim.communicationEmailIntent=matchEmailIntent(claim,now);await D.collection('lead_purchase_claims').insertOne(claim);
 const interrupted={collection:n=>n==='quotes'?{findOne:k=>D.collection(n).findOne(k),updateOne:async()=>{throw Error('interrupted');}}:D.collection(n)};
 await assert.rejects(recordCommunicationEmail(interrupted,'quotes',q));await recoverCommunicationEmails(D);let calls=[];const deliver=async({to},row)=>{calls.push([to,row.name]);return {status:'sent',mock:false,msgId:'fixture'};};
 await Promise.all(Array.from({length:6},()=>drainCommunicationEmails(D,deliver)));assert.equal(calls.length,3);assert.deepEqual(calls.map(x=>x[1]).sort(),['job-match','new-message','quote-received']);
 await recoverCommunicationEmails(D);await drainCommunicationEmails(D,deliver);assert.equal(calls.length,3);
 const read={...msg,_id:'m2-doc',id:'m2'};await D.collection('chat_messages').insertOne(read);await recoverCommunicationEmails(D);await D.collection('chat_messages').updateOne({_id:read._id},{$addToSet:{readBy:'u'}});await drainCommunicationEmails(D,deliver);assert.equal(calls.length,3);assert.equal((await D.collection('email_outbox').findOne({eventId:'m2'})).status,'skipped');
 const duplicate={...msg,_id:'m3-doc',id:'m3'};await D.collection('chat_messages').insertOne(duplicate);await recoverCommunicationEmails(D);await D.collection('chat_rooms').insertOne({...room,_id:'r-dup'});await drainCommunicationEmails(D,deliver);assert.equal(calls.length,3);assert.equal((await D.collection('email_outbox').findOne({eventId:'m3'})).status,'skipped');
 await D.collection('quotes').insertOne({_id:'old',id:'old',clientId:'c',proId:'p',dashboardDeliveredAt:now});await recoverCommunicationEmails(D);assert.equal(await D.collection('email_outbox').countDocuments({eventId:'old'}),0);
 assert.equal(communicationDeliveryEnabled({APP_ENV:'isolated'}),false);console.log('PASS communication outbox: quote-received, new-message, completed auto-match, pre-ack recovery, single delivery, read/duplicate suppression and no legacy replay');
}finally{try{await D.dropDatabase();}finally{await client.close();}}
