import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {financialDiscrepancies} from '../lib/financial-discrepancies.mjs';

test('completed payment review checks recipient and grant evidence independently of ledger entries', async () => {
 const key = createHash('sha256').update('session').digest('hex');
 const payment = {_id:'p', sessionId:'session', proId:'pro', userId:'owner', credits:10, couponBonus:2, grantProfileDocumentId:'document'};
 let profile = {paymentGrants:{[key]:10}, couponGrants:{[key]:2}};
 const empty = {toArray:async () => []};
 const database = {collection(name) {
  return {
   aggregate:() => empty, listIndexes:() => empty,
   find:() => ({sort:() => ({limit:() => ({toArray:async () => name === 'payment_transactions' ? [payment] : []})})}),
   async findOne(query) {
    if(name === 'credits_transactions') return {proId:'pro', amount:query._id.endsWith(':coupon') ? 2 : 10};
    assert.equal(name,'pro_profiles');
    assert.deepEqual(query,{_id:'document', id:'pro', userId:'owner'});
    return profile;
   }
  };
 }};
 const findings = async () => (await financialDiscrepancies(database)).findings.map(row => row.kind);
 assert.deepEqual(await findings(), []);
 profile = {};
 assert.deepEqual(await findings(), ['conflicting_payment_grant','conflicting_coupon_grant']);
 profile = null;
 assert.deepEqual(await findings(), ['missing_payment_recipient']);
 delete payment.grantProfileDocumentId;
 assert.deepEqual(await findings(), []);
 delete payment.sessionId;
 assert.deepEqual(await findings(), ['missing_payment_session']);
});
