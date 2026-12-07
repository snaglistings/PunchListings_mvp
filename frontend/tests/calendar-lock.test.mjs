import test from 'node:test';
import assert from 'node:assert/strict';
import {withCalendarLock} from '../lib/calendar-lock.mjs';
function fixture(){
 const rows=new Map();
 const D={collection:()=>({insertOne:async r=>{if(rows.has(r._id))throw Object.assign(Error('duplicate'),{code:11000});rows.set(r._id,r);},deleteOne:async q=>{if(rows.get(q._id)?.owner!==q.owner)return {deletedCount:0};rows.delete(q._id);return {deletedCount:1};}})};
 return {D,rows};
}
test('concurrent calendar requests cannot both execute',async()=>{
 const {D,rows}=fixture();let release;const barrier=new Promise(r=>release=r);let entered=0;
 const first=withCalendarLock(D,'p1',async()=>{entered++;await barrier;return 'created';},()=> 'busy');
 assert.equal(await withCalendarLock(D,'p1',async()=>{entered++;return 'created';},()=> 'busy'),'busy');
 assert.equal(await withCalendarLock(D,'p2',async()=> 'independent',()=> 'busy'),'independent');
 release();assert.equal(await first,'created');assert.equal(entered,1);assert.equal(rows.size,0);
});
test('ambiguous failure retains calendar lock and prevents further mutations',async()=>{
 const {D,rows}=fixture();
 await assert.rejects(withCalendarLock(D,'p1',async()=>{throw Error('ambiguous insert');},()=> 'busy'));
 assert.equal(rows.size,1);
 assert.equal(await withCalendarLock(D,'p1',async()=>assert.fail('must not execute'),()=> 'busy'),'busy');
});
