import test from 'node:test';
import assert from 'node:assert/strict';
import {sessionRecordClaims,validSessionRecord,validSessionVersion,sameAccountRecordId} from '../lib/session-record-binding.mjs';
import {reserveOAuthStart,reserveOAuthCallback,readOAuthJson} from '../lib/google-oauth-state.mjs';
test('new OAuth sessions bind the exact record and distinguish string from BSON identity',()=>{
  const hex='0123456789abcdef01234567',u={_id:hex,role:'client',tokenVersion:2};
  const claims={...sessionRecordClaims(u,true),tv:2};
  assert.equal(validSessionRecord(claims,u),true);
  assert.equal(validSessionRecord(claims,{...u,_id:'replacement'}),false);
  assert.equal(validSessionRecord(claims,{...u,_id:{_bsontype:'ObjectId',toHexString:()=>hex}}),false);
  assert.equal(validSessionRecord(claims,{...u,role:'admin'}),false);
  assert.throws(()=>sessionRecordClaims({_id:null,role:'pro'},true));
  assert.equal(validSessionRecord({},u),true); // legacy sessions unchanged
  assert.equal(validSessionVersion(claims,u),true);
  for(const v of [3,'2',-1,NaN,1.5])assert.equal(validSessionVersion(claims,{...u,tokenVersion:v}),false);
});
test('callback quotas are independent of start quota and bind account-specific buckets',async()=>{
  const rows=new Map();const D={collection:()=>({updateOne:async(q,u)=>{if(u.$setOnInsert){if(!rows.has(q._id))rows.set(q._id,0);return {modifiedCount:0};}if(rows.get(q._id)>=q.attempts.$lt)return {modifiedCount:0};rows.set(q._id,rows.get(q._id)+1);return {modifiedCount:1};}})};
  const now=1796644800000;
  for(let i=0;i<30;i++)assert.equal(await reserveOAuthStart(D,now),true);
  assert.equal(await reserveOAuthStart(D,now),false);
  assert.equal(await reserveOAuthCallback(D,now),true);
  for(let i=0;i<5;i++)assert.equal(await reserveOAuthCallback(D,now,'owner-1'),true);
  assert.equal(await reserveOAuthCallback(D,now,'owner-1'),false);
  assert.equal(await reserveOAuthCallback(D,now,'owner-2'),true);
  assert.equal(await reserveOAuthCallback(D,now+60000,'owner-1'),true);
});
test('streamed OAuth JSON is bounded before parsing and rejects nonobject input',async()=>{
  const req=body=>new Request('https://example.invalid',{method:'POST',body});
  assert.deepEqual(await readOAuthJson(req('{"role":"pro"}')),{role:'pro'});
  for(const body of ['{"value":"'+'x'.repeat(8192)+'"}','[]','null','{invalid'])await assert.rejects(readOAuthJson(req(body)));
});

test('shared identity equality rejects BSON equals coercion in either direction',()=>{
 const hex='0123456789abcdef01234567';
 const oid=()=>({_bsontype:'ObjectId',toHexString:()=>hex,equals:()=>true});
 assert.equal(sameAccountRecordId(oid(),hex),false);
 assert.equal(sameAccountRecordId(hex,oid()),false);
 assert.equal(sameAccountRecordId(oid(),oid()),true);
 assert.equal(sameAccountRecordId(hex,hex),true);
 assert.equal(sameAccountRecordId(null,null),false);
 assert.equal(sameAccountRecordId({},{}),false);
});
