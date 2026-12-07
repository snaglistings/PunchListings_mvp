import test from 'node:test';
import assert from 'node:assert/strict';
import {createNotificationRequest} from '../lib/notification-poll.mjs';
test('notification requests coalesce only while in flight and never across accounts',async()=>{
 const pending=[],request=createNotificationRequest((url,opts)=>new Promise(resolve=>pending.push({url,opts,resolve})));
 const a=new AbortController(),b=new AbortController(),x=request('one',a.signal),y=request('one',b.signal),z=request('two');
 await Promise.resolve();assert.equal(pending.length,2);assert.match(pending[0].url,/userId=one$/);assert.match(pending[1].url,/userId=two$/);
 a.abort();await assert.rejects(x,{name:'AbortError'});assert.equal(pending[0].opts.signal.aborted,false);
 pending[0].resolve({ok:true,status:200,json:async()=>[{id:'one'}]});pending[1].resolve({ok:false,status:403});
 assert.deepEqual((await y).data,[{id:'one'}]);assert.equal((await z).status,403);
 const fresh=request('one');await Promise.resolve();assert.equal(pending.length,3);pending[2].resolve({ok:true,status:200,json:async()=>[]});await fresh;
});
test('last consumer aborts transport and a subsequent request does not join the cancelled entry',async()=>{
 const pending=[],request=createNotificationRequest((url,opts)=>new Promise((resolve,reject)=>{pending.push({opts,resolve});opts.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});}));
 const a=new AbortController(),x=request('one',a.signal);await Promise.resolve();a.abort();await assert.rejects(x,{name:'AbortError'});assert.equal(pending[0].opts.signal.aborted,true);
 const fresh=request('one');await Promise.resolve();assert.equal(pending.length,2);pending[1].resolve({ok:false,status:503});assert.equal((await fresh).status,503);
});
