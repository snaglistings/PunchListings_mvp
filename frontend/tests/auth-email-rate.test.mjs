import test from 'node:test';
import assert from 'node:assert/strict';
import {allowAuthEmail} from '../lib/auth-email-rate.mjs';
test('fourth request denied and next window allowed',async()=>{
 const rows=new Map();
 const D={collection:()=>({createIndex:async()=>{},updateOne:async(q)=>{
 const count=rows.get(q._id)||0;
 if(count>=q.count.$lt) throw Object.assign(new Error('duplicate'),{code:11000});
 rows.set(q._id,count+1);
 }})};
 for(let i=0;i<3;i++) assert.equal(await allowAuthEmail(D,'reset','a@example.com',0),true);
 assert.equal(await allowAuthEmail(D,'reset','a@example.com',0),false);
 assert.equal(await allowAuthEmail(D,'reset','b@example.com',0),true);
 assert.equal(await allowAuthEmail(D,'reset','a@example.com',900000),true);
});
