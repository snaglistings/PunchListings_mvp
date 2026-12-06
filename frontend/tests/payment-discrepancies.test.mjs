import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {financialDiscrepancies, historicalEvidence} from '../lib/financial-discrepancies.mjs';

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
 assert.deepEqual(await findings(), ['unbound_payment_recipient']);
 delete payment.sessionId;
 assert.deepEqual(await findings(), ['missing_payment_session']);
});

test('historical payment review flags shared session IDs and keeps provider verification open', async () => {
 const rows = ['shared', 'unique', '   '].map((sessionId, index) => ({
  _id: index, proId: 'pro', credits: 10, sessionId
 }));
 const queries = [];
 const database = {collection(name) {
  if (name === 'pro_profiles') return {find:() => ({limit:() => ({toArray:async () => [{_id:'profile'}]})})};
  assert.equal(name, 'payment_transactions');
  return {async findOne(query) {
   queries.push(query);
   return query.sessionId === 'shared' ? {_id:'another-payment'} : null;
  }};
 }};
 const result = await historicalEvidence(database, 'payment', rows);
 assert.deepEqual(queries, [
  {sessionId:'shared', _id:{$ne:0}}, {sessionId:'unique', _id:{$ne:1}}
 ]);
 assert.deepEqual(result.map(row => row.reviewIssues), [
  ['duplicate_provider_session','external_provider_evidence_required'],
  ['external_provider_evidence_required'],
  ['missing_provider_session','external_provider_evidence_required']
 ]);
});

test('historical review identifies repeated awards for either referral role', async () => {
 for (const link of ['referrerProId', 'referredProId']) {
  const row = {_id:'award', proId:'me', amount:5, meta:{[link]:'peer'}};
  let repeated = true;
  const database = {collection(name) {
   const matches = name === 'pro_profiles' ? [{_id:'profile'}] : [{amount:5}];
   return {
    find:() => ({limit:() => ({toArray:async () => matches})}),
    async findOne(query) {
     assert.equal(name,'credits_transactions');
     assert.deepEqual(query,{_id:{$ne:'award'},type:'referral_bonus',proId:'me',['meta.'+link]:'peer'});
     return repeated ? {_id:'other-award'} : null;
    }
   };
  }};
  const issues = async () => (await historicalEvidence(database,'referral',[row]))[0].reviewIssues;
  assert.deepEqual(await issues(), ['multiple_awards_for_referral_role','historical_award_policy_requires_review']);
  repeated = false;
  assert.deepEqual(await issues(), ['historical_award_policy_requires_review']);
 }
});

test('historical refund review flags one decision referenced by multiple refund records', async () => {
 const row = {_id:'refund-a', proId:'pro', leadId:'lead', amount:4, refundDecisionId:'decision'};
 let shared = true;
 const database = {collection(name) {
  return {
   find(query) {
    let matches = [{_id:'profile'}];
    if (name === 'refund_decisions') matches = [{id:'decision', refundCredits:4}];
    if (name === 'credits_transactions') matches = query.type === 'refund' ? [row] : [{amount:-8}];
    return {limit:() => ({toArray:async () => matches})};
   },
   async findOne(query) {
    assert.equal(name,'credits_transactions');
    assert.deepEqual(query,{type:'refund',refundDecisionId:'decision',_id:{$ne:'refund-a'}});
    return shared ? {_id:'refund-b'} : null;
   }
  };
 }};
 const issues = async () => (await historicalEvidence(database,'refund',[row]))[0].reviewIssues;
 assert.deepEqual(await issues(), ['shared_refund_decision']);
 shared = false;
 assert.deepEqual(await issues(), []);
});

test('financial index review distinguishes restricted and unrestricted uniqueness', async () => {
 const empty = {toArray:async () => []};
 const indexes = {
  payment_transactions:[{unique:true,key:{sessionId:-1},partialFilterExpression:{status:'paid'}}],
  pro_profiles:[{unique:true,key:{id:1},sparse:true},{unique:true,key:{id:-1}}],
  payment_reversal_events:[{unique:true,key:{eventId:-1,liveMode:1},sparse:true}]
 };
 const database = {collection(name) { return {
  aggregate:() => empty, listIndexes:() => ({toArray:async () => indexes[name] || []}),
  find:() => ({sort:() => ({limit:() => empty})})
 }; }};
 const {indexReview} = await financialDiscrepancies(database);
 const scope = (collection,field) => indexReview.find(row => row.collection === collection && row.field === field).uniqueIndexScope;
 assert.equal(scope('payment_transactions','sessionId'),'restricted');
 assert.equal(scope('payment_transactions','id'),'none');
 for(const collection of ['quotes','invoices','estimate_templates','recurring_invoices'])assert.equal(scope(collection,'id'),'none');
 assert.equal(scope('pro_profiles','id'),'all_documents');
 assert.equal(scope('payment_reversal_events','liveMode,eventId'),'restricted');
});

test('duplicate group review reports truncation only when another group exists', async () => {
 const empty = {toArray:async () => []};
 for (const count of [0, 1, 2]) {
  const database = {collection(name) {return {
   listIndexes:() => empty,
   find:() => ({sort:() => ({limit:() => empty})}),
   aggregate(pipeline) {
    const field = pipeline[1].$group._id;
    if (name !== 'payment_reversal_events' && field !== '$sessionId') return empty;
    const rows = Array.from({length:count}, (_, i) => ({
     _id:name === 'payment_reversal_events' ? {liveMode:false,eventId:String(i)} : String(i), count:2
    }));
    return {toArray:async () => rows.slice(0,pipeline.at(-1).$limit)};
   }
  };}};
  const {indexReview} = await financialDiscrepancies(database,1);
  for (const field of ['sessionId','liveMode,eventId']) {
   const review = indexReview.find(row => row.field === field);
   assert.equal(review.duplicateGroups, Math.min(1,count));
   assert.equal(review.truncated, count > 1);
  }
 }
});

test('accounting review reports missing retained markers and uncertain delivery without writing',async()=>{
 const refund={_id:'refund',profileRecordId:'profile',proId:'p',userId:'u',amount:4,state:'completed'};
 const adjustment={_id:'adjust',profileRecordId:'profile',proId:'p',userId:'u',amount:-3,state:'rejected'};
 const delivery={_id:'delivery',state:'calling',createdAt:new Date(0),proId:'p'};
 const rows={refund_claims:[refund],admin_credit_adjustments:[adjustment],document_deliveries:[delivery]};
 const D={collection:name=>({aggregate:()=>({toArray:async()=>[]}),listIndexes:()=>({toArray:async()=>[]}),find:()=>({sort(){return this;},limit(){return this;},toArray:async()=>rows[name]??[]}),findOne:async q=>name==='pro_profiles'?{refundGrants:{},adminAdjustmentGrants:{adjust:{amount:-3,state:'rejected'}}}:name==='credits_transactions'?{proId:'p',amount:4}:null})};
 const report=await financialDiscrepancies(D);
 assert.ok(report.findings.some(x=>x.kind==='missing_or_conflicting_accounting_marker'&&x.record==='refund'));
 assert.ok(!report.findings.some(x=>x.record==='adjust'));
 assert.ok(report.findings.some(x=>x.kind==='uncertain_document_delivery'&&x.record==='delivery'));
});

test('reverse receipt review identifies orphan, wrong amount and rejected claims without replay',async()=>{
 const rows=[
  {_id:'refund:missing',proId:'p',amount:4},
  {_id:'admin-adjust:rejected',proId:'p',amount:-3},
  {_id:'referral:claim:referee',proId:'p',amount:9},
  {_id:'lead-purchase:lead:bonus',proId:'p',amount:2}
 ];
 const claims={admin_credit_adjustments:{rejected:{_id:'rejected',proId:'p',amount:-3,state:'rejected'}},referral_redemptions:{claim:{_id:'claim',profileId:'p',refereeBonus:3}},lead_purchase_claims:{lead:{_id:'lead',proId:'p',bonus:2}}};
 const db={collection:name=>({aggregate:()=>({toArray:async()=>[]}),listIndexes:()=>({toArray:async()=>[]}),find:()=>({sort(){return this},limit(){return this},toArray:async()=>name==='credits_transactions'?rows:[]}),findOne:async q=>claims[name]?.[q._id]??null})};
 const report=await financialDiscrepancies(db);
 assert.deepEqual(report.findings.map(x=>[x.record,x.kind]),[
 ['refund:missing','orphan_financial_receipt'],['admin-adjust:rejected','conflicting_financial_receipt'],['referral:claim:referee','conflicting_financial_receipt']]);
 assert.ok(report.coverage.some(x=>x.direction==='receipt_to_claim'&&x.scanned===4));
});
