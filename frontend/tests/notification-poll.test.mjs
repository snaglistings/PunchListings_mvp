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

test('all consumers cancel before dispatch without invoking transport',async()=>{
 let calls=0;
 const request=createNotificationRequest(async()=>{calls++;return {ok:true,status:200,json:async()=>[]};});
 const a=new AbortController(),b=new AbortController();
 const x=request('one',a.signal),y=request('one',b.signal);
 a.abort();b.abort();
 await Promise.all([assert.rejects(x,{name:'AbortError'}),assert.rejects(y,{name:'AbortError'})]);
 assert.equal(calls,0);
 assert.deepEqual((await request('one')).data,[]);assert.equal(calls,1);
});
test('burst coalescing bounds transport count per account without caching or sharing across accounts',async()=>{
 const pending=[],request=createNotificationRequest((url,opts)=>new Promise(resolve=>pending.push({url,opts,resolve})));
 const accounts=Array.from({length:20},(_,i)=>'account-'+i);
 const calls=accounts.flatMap(id=>Array.from({length:50},()=>request(id)));
 await Promise.resolve();
 assert.equal(pending.length,20);assert.equal(new Set(pending.map(x=>x.url)).size,20);
 for(const entry of pending)entry.resolve({ok:true,status:200,json:async()=>entry.url});
 const results=await Promise.all(calls);
 for(let i=0;i<results.length;i++)assert.equal(results[i].data,'/api/notifications?userId='+accounts[Math.floor(i/50)]);
 const next=request(accounts[0]);await Promise.resolve();assert.equal(pending.length,21);
 pending[20].resolve({ok:true,status:200,json:async()=>[]});await next;
});
test('transport and JSON failures release the in-flight entry for retry',async()=>{
 let calls=0;const request=createNotificationRequest(async()=>{
  calls++;
  if(calls===1)throw Error('transport unavailable');
  if(calls===2)return {ok:true,status:200,json:async()=>{throw Error('invalid JSON');}};
  return {ok:true,status:200,json:async()=>['recovered']};
 });
 const a=request('one'),b=request('one');
 await Promise.all([assert.rejects(a,/transport unavailable/),assert.rejects(b,/transport unavailable/)]);
 assert.equal(calls,1);
 await assert.rejects(request('one'),/invalid JSON/);assert.equal(calls,2);
 assert.deepEqual((await request('one')).data,['recovered']);assert.equal(calls,3);
});
