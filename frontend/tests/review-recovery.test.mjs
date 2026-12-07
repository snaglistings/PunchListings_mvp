import test from 'node:test';import assert from 'node:assert/strict';import {recoverReview} from '../lib/review-recovery.mjs';
test('pending review recovery retries failed writes and preserves read notifications',async()=>{
 const row={_id:'r',id:'r',proId:'p',proDocumentId:'p-doc',proUserId:'u',jobId:'j',jobDocumentId:'j-doc',authorId:'c',summaryPending:true,notificationPending:true,createdAt:new Date()};
 const notifications=new Map();let fail=true;const pro={_id:'p-doc',id:'p',userId:'u'};let duplicate=false;
 const D={collection:n=>({
 findOne:async q=>q._id?.$ne?(duplicate&&n==='pro_profiles'?{_id:'duplicate'}:null):n==='pro_profiles'?pro:n==='jobs'?{_id:'j-doc',id:'j',clientId:'c',assignedProId:'p',status:'completed'}:null,
 aggregate:()=>({toArray:async()=>[{avg:4.5,count:2}]}),
 updateOne:async(q,u)=>{if(fail)throw Error('fixture outage');if(n==='reviews')Object.assign(row,u.$set);if(n==='notifications'&&!notifications.has(q._id))notifications.set(q._id,{...u.$setOnInsert});return {matchedCount:1};}
 })};
 assert.deepEqual(await recoverReview(D,row,pro),{summaryPending:true,notificationPending:true});
 fail=false;assert.deepEqual(await recoverReview(D,row,pro),{summaryPending:false,notificationPending:false});
 notifications.get('review-r').read=true;row.notificationPending=true;duplicate=true;assert.equal((await recoverReview(D,row,pro)).notificationPending,true);duplicate=false;
 await recoverReview(D,row,pro);assert.equal(notifications.size,1);assert.equal(notifications.get('review-r').read,true);
});
