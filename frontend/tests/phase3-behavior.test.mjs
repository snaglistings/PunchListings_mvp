import test from 'node:test';
import assert from 'node:assert/strict';
import {appointmentInstant} from '../lib/appointment-time.mjs';
import {schedulerAuthorized} from '../lib/scheduler-auth.mjs';
import {signEstimate,validEstimate} from '../lib/estimate-share.mjs';
import {queueKey,enqueueEmail,drainEmail} from '../lib/email-queue.mjs';
test('explicit offsets convert to UTC and invalid dates reject',()=>{
 assert.equal(appointmentInstant('2026-12-02','09:30','-05:00').toISOString(),'2026-12-02T14:30:00.000Z');
 assert.throws(()=>appointmentInstant('2026-02-30','09:30','-05:00'));
 assert.throws(()=>appointmentInstant('2026-12-02','09:30',undefined));
});
test('scheduler fails closed',()=>{const s='a'.repeat(32);assert.equal(schedulerAuthorized('Bearer '+s,s),true);assert.equal(schedulerAuthorized('Bearer wrong',s),false);assert.equal(schedulerAuthorized('Bearer undefined',undefined),false);});
test('estimate capability binds document and expiry',()=>{const s='b'.repeat(32),now=Date.now(),t=signEstimate('one',now+1000,s);assert.equal(validEstimate('one',t,s,now),true);assert.equal(validEstimate('two',t,s,now),false);assert.equal(validEstimate('one',t,s,now+1001),false);});
test('queue identity binds recipient and event; enqueue uses insert-only update',async()=>{const e={name:'new-message',eventId:'1',userId:'a',path:'/chat'};assert.notEqual(queueKey(e),queueKey({...e,userId:'b'}));let call;await enqueueEmail({collection:()=>({updateOne:async(...a)=>{call=a;}})},e);assert.equal(call[0]._id,queueKey(e));assert.equal(call[1].$setOnInsert.status,'pending');assert.equal(call[2].upsert,true);});
test('worker records accepted delivery with lease guard',async()=>{let calls=0,write;const c={findOneAndUpdate:async()=>calls++?null:{_id:'x',attempts:1},updateOne:async(...a)=>{write=a;},updateMany:async()=>{}};assert.equal(await drainEmail({collection:()=>c},async()=>({status:'accepted'})),1);assert.equal(write[1].$set.status,'accepted');assert.ok(write[0].lease);});
