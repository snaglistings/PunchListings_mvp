import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {historicalWalletPage} from '../lib/financial-discrepancies.mjs';
const name=process.env.DB_NAME,uri=process.env.MONGO_URL;
assert.equal(process.env.CONFIRM_ISOLATED_STAGING,'true');assert.match(name??'',/^policy_staging_[A-Za-z0-9_]+$/);assert.equal(uri,'mongodb://127.0.0.1:42491/'+name);
const client=new MongoClient(uri);await client.connect();const D=client.db(name+'_wallet');
try{
 await D.collection('users').insertMany([{id:'u1',role:'pro'},{id:'u2',role:'pro'},{id:'u3',role:'pro'}]);
 await D.collection('pro_profiles').insertMany([{_id:'a',id:'p1',userId:'u1',credits:458},{_id:'b',id:'p2',userId:'u2',credits:6},{_id:'c',id:'p2',userId:'u3',credits:9}]);
 await D.collection('credits_transactions').insertMany([{id:'t1',proId:'p1',amount:65},{id:'t2',proId:'p2',amount:6}]);
 const first=await historicalWalletPage(D,{limit:1});assert.equal(first.rows[0].unexplainedVariance,393);assert.equal(first.rows[0].unboundRows,1);assert.equal(first.rows[0].reviewStatus,'review_required');assert.equal(first.next,'a');
 const rest=await historicalWalletPage(D,{after:first.next});assert.equal(rest.rows.length,2);assert.ok(rest.rows.every(x=>x.ledgerNet===null&&x.reviewIssues.includes('ambiguous_or_missing_account')));
 await D.collection('credits_transactions').insertOne({id:'t1',proId:'p1',amount:1});
 const duplicate=await historicalWalletPage(D,{limit:1});assert.equal(duplicate.rows[0].ledgerNet,null);assert.ok(duplicate.rows[0].reviewIssues.includes('missing_or_duplicate_ledger_identity'));
 const truncated=await historicalWalletPage(D,{limit:1,ledgerLimit:1});assert.equal(truncated.rows[0].unexplainedVariance,null);assert.ok(truncated.rows[0].reviewIssues.includes('ledger_scan_truncated'));
 assert.equal((await D.collection('pro_profiles').findOne({_id:'a'})).credits,458);
 assert.equal(await D.collection('credits_transactions').countDocuments({}),3);
 console.log('PASS wallet variance review: 393 synthetic discrepancy, pagination, ambiguity, duplicate ledger, truncation, no writes');
}finally{try{await D.dropDatabase();}finally{await client.close();}}
