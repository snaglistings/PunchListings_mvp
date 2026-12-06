import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {MongoClient,ObjectId} from 'mongodb';
import {receiptKey,drainReceiptEmail,resolveReceiptRecipient,receiptDeliveryEnabled,receiptWorkerAuthorized} from '../lib/payment-receipt-email.mjs';
const name=process.env.DB_NAME,uri=process.env.MONGO_URL;
assert.equal(process.env.CONFIRM_ISOLATED_STAGING,'true');
assert.match(name??'',/^policy_staging_[A-Za-z0-9_]+$/);
assert.equal(uri,'mongodb://127.0.0.1:42491/'+name);
assert.equal(receiptDeliveryEnabled({}),false);
assert.equal(receiptWorkerAuthorized('Bearer x','x'),false);
assert.equal(receiptWorkerAuthorized('Bearer '+'a'.repeat(32),'a'.repeat(32)),true);
const client=new MongoClient(uri);await client.connect();const D=client.db(name+'_receipt_worker');
try{
 const make=async({liveMode=true,verified=true,opted=true}={})=>{
  const s=randomUUID(),userId='u'+s,proId='p'+s,eventId='cs_'+s,profileDocumentId=new ObjectId(),paymentDocumentId=new ObjectId(),key=createHash('sha256').update(eventId).digest('hex'),email=s+'@example.invalid';
  const row={_id:receiptKey(eventId,userId),name:'credit-purchase',eventId,userId,path:'/pro/wallet',receiptVersion:1,paymentDocumentId,profileDocumentId,liveMode,status:'pending',attempts:0,createdAt:new Date(),nextAt:new Date(0)};
  await D.collection('payment_transactions').insertOne({_id:paymentDocumentId,sessionId:eventId,userId,proId,grantProfileDocumentId:profileDocumentId,fulfillmentVersion:1,receiptIntentVersion:1,fulfillmentState:'completed',status:'complete',paymentStatus:'paid',liveMode,verifiedAt:new Date(),credits:10,packageId:'starter'});
  await D.collection('pro_profiles').insertOne({_id:profileDocumentId,id:proId,userId,paymentGrants:{[key]:10}});
  await D.collection('credits_transactions').insertOne({_id:'stripe:'+key+':purchase',stripeSessionId:eventId,proId,amount:10,type:'purchase',status:'paid',packageId:'starter'});
  await D.collection('users').insertOne({id:userId,role:'pro',status:'active',email,verifiedEmail:verified,verifiedEmailAt:new Date(),verifiedEmailDestination:email,emailPreferences:{'credit-purchase':opted}});
  await D.collection('email_outbox').insertOne(row);return row;
 };
 let calls=0;const deliver=async()=>{calls++;return {status:'sent',mock:false,msgId:'synthetic-provider-id'};};
 const row=await make();assert.ok(await resolveReceiptRecipient(D,row));
 await Promise.all(Array.from({length:12},()=>drainReceiptEmail(D,deliver)));
 assert.equal(calls,1);assert.equal((await D.collection('email_outbox').findOne({_id:row._id})).status,'accepted');
 await drainReceiptEmail(D,deliver);assert.equal(calls,1);
 for(const opts of [{liveMode:false},{verified:false},{opted:false}]){
  const r=await make(opts);await drainReceiptEmail(D,deliver);assert.equal((await D.collection('email_outbox').findOne({_id:r._id})).status,'skipped');
 }
 const ambiguous=await make();await D.collection('users').insertOne({id:ambiguous.userId,role:'pro'});
 await drainReceiptEmail(D,deliver);assert.equal((await D.collection('email_outbox').findOne({_id:ambiguous._id})).status,'skipped');
 const expired=await make();await D.collection('email_outbox').updateOne({_id:expired._id},{$set:{status:'working',attempts:1,lease:'old',leaseUntil:new Date(0)}});
 await drainReceiptEmail(D,deliver);assert.equal((await D.collection('email_outbox').findOne({_id:expired._id})).status,'uncertain');assert.equal(calls,1);
 const unknown=await make();await drainReceiptEmail(D,async()=>{calls++;throw Error('lost acknowledgement');});
 await drainReceiptEmail(D,deliver);assert.equal(calls,2);assert.equal((await D.collection('email_outbox').findOne({_id:unknown._id})).status,'uncertain');
 console.log('PASS receipt queue: atomic claim, duplicate suppression, verified recipient/preferences, test-mode isolation and uncertain recovery');
}finally{await client.dropDatabase(D.databaseName);await client.close();}
