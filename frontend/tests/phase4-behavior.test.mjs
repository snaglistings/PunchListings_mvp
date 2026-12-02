import test from 'node:test';
import assert from 'node:assert/strict';
import {lowCreditCrossed,disputeAccess,disputeEvents,receiptEvent} from '../lib/phase4-events.mjs';
import {queueKey,enqueueEmail} from '../lib/email-queue.mjs';
const pro={id:'p',userId:'u'},d={id:'d',clientId:'c',proId:'p'};
test('low credit only on threshold crossing',()=>{
 assert.equal(lowCreditCrossed(6,5),true);
 for(const pair of [[5,4],[4,10],[10,-1],['6',5]])assert.equal(lowCreditCrossed(...pair),false);
});
test('receipt rejects legacy paid rows and mismatched owners',()=>{
 const order={sessionId:'s',proId:'p',credits:10,paymentStatus:'paid'};
 assert.equal(receiptEvent(order,pro),null);
 const verified={...order,settlementVersion:1,providerVerified:true,settledAt:new Date()};
 assert.equal(receiptEvent(verified,{...pro,id:'other'}),null);
 assert.equal(receiptEvent(verified,pro).userId,'u');
});
test('dispute access and recipients are bound to parties',()=>{
 assert.equal(disputeAccess({id:'x',role:'client'},d,pro),false);
 assert.equal(disputeAccess({id:'u',role:'pro'},d,pro),true);
 assert.equal(disputeAccess({id:'c',role:'client'},d,pro),true);
 assert.deepEqual(disputeEvents(d,pro,'dispute-opened').map(e=>e.userId),['c','u']);
 assert.notEqual(queueKey(disputeEvents(d,pro,'dispute-opened')[0]),queueKey(disputeEvents(d,pro,'dispute-resolved')[0]));
});
test('outbox propagates transaction session',async()=>{
 const session={},event=disputeEvents(d,pro,'dispute-opened')[0];
 let args;
 await enqueueEmail({collection:()=>({updateOne:async(...a)=>{args=a;}})},event,session);
 assert.equal(args[2].session,session);
 assert.equal(args[0]._id,queueKey(event));
 assert.equal(args[1].$setOnInsert.status,'pending');
});
