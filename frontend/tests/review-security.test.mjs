import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {validId,uniqueScheduleRecord} from '../lib/schedule-security.mjs';
import {sameAccountRecordId} from '../lib/session-record-binding.mjs';
import {uniqueProfile} from '../lib/core-integrity.mjs';
async function fixture(actor,options={}){
 const rows=[],writes=[],reads=[];
 const D={collection:name=>({
 findOne:async q=>{reads.push({name,q});if(name==='jobs'){if(options.ineligible)return null;if(q._id?.$ne)return options.duplicateJob?{_id:'duplicate-job'}:null;return {id:'completed-job',_id:options.crossType&&q.id?{_bsontype:'ObjectId',toHexString:()=> '0123456789abcdef01234567',toString:()=> '0123456789abcdef01234567'}:options.crossType?'0123456789abcdef01234567':'job-doc',clientId:'c1',assignedProId:'p1',status:'completed'};}if(name==='pro_profiles'){if(q._id?.$ne)return options.duplicateProfile?{_id:'duplicate-pro'}:null;return q.$or?.some(x=>x.id==='p1')?{_id:'pro-doc',id:'p1',userId:'pro-user'}:null;}return rows.find(x=>x.proId===q.proId&&x.authorId===q.authorId)||null;},
 insertOne:async d=>{if(name==='reviews'){if(rows.some(x=>x._id===d._id))throw Object.assign(Error('duplicate'),{code:11000});rows.push(d);}if(name==='notifications'&&options.fail)throw Error('private');writes.push({name,d});},
 aggregate:()=>({toArray:async()=>[{avg:5,count:rows.length}]}),
 updateOne:async()=>{if(options.fail)throw Error('private');},
 find:(q,o)=>{reads.push({name,q,o});const cursor={sort:()=>cursor,limit:()=>cursor,toArray:async()=>[{id:'r',proId:'p1',author:'Client',rating:5,comment:'Good',authorId:'private',email:'private'}]};return cursor;}
 })};
 const context=vm.createContext({URL,Response,Date});
 const deps={'@/lib/session-record-binding.mjs':{sameAccountRecordId},'@/lib/review-recovery.mjs':{recoverReview:async()=>({summaryPending:!!options.fail,notificationPending:!!options.fail})},'@/lib/api-helpers':{db:async()=>D,json:(b,s=200)=>Response.json(b,{status:s})},'@/lib/jwt':{getUserFromRequest:async()=>actor},'@/lib/schedule-security.mjs':{validId,uniqueScheduleRecord},'@/lib/core-integrity.mjs':{uniqueProfile},'node:crypto':{createHash}};
 const m=new vm.SourceTextModule(await readFile(new URL('../app/api/reviews/route.js',import.meta.url),'utf8'),{context});
 await m.link(s=>new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v);},{context}));await m.evaluate();
 return {rows,writes,reads,post:body=>m.namespace.POST({json:async()=>body}),get:q=>m.namespace.GET({url:'https://example.test/api?'+q})};
}
const client={id:'c1',role:'client',name:'Actual client'},body={proId:'p1',rating:5,comment:'Good'};
test('reviews require authenticated client and reject forged author',async()=>{
 for(const [actor,status] of [[null,401],[{id:'p',role:'pro'},403],[{id:'a',role:'admin'},403]]){const f=await fixture(actor);assert.equal((await f.post(body)).status,status);assert.equal(f.writes.length,0);}
 const f=await fixture(client);assert.equal((await f.post({...body,authorId:'other'})).status,403);
 assert.equal((await f.post({...body,author:'Fake'})).status,200);assert.equal(f.rows[0].author,'Actual client');assert.equal(f.rows[0].authorId,'c1');
});
test('review validates integer rating, comment, professional and duplicate submissions',async()=>{
 const f=await fixture(client);for(const rating of [0,6,4.5,'5',null])assert.equal((await f.post({...body,rating})).status,400);
 assert.equal((await f.post({...body,comment:' '})).status,400);assert.equal((await f.post({...body,proId:'missing'})).status,404);
 const responses=await Promise.all([f.post(body),f.post(body)]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);assert.equal(f.rows.length,1);
});
test('public reviews redact author identifiers and private fields; author filters are self-only',async()=>{
 const f=await fixture(client);assert.equal((await f.get('authorId=other')).status,403);
 assert.equal((await fixture(null)).rows.length,0);const g=await fixture(null);assert.equal((await g.get('authorId=c1')).status,401);
 const res=await g.get('proId=p1');assert.equal(res.status,200);assert.doesNotMatch(await res.text(),/private|authorId|email/);
});
test('secondary update failures do not invalidate an already committed review',async()=>{
 const f=await fixture(client,{fail:true});const res=await f.post(body);assert.equal(res.status,200);const b=await res.json();assert.equal(b.summaryPending,true);assert.equal(b.notificationPending,true);assert.equal(f.rows.length,1);
});

test('review eligibility requires a completed job belonging to the authenticated client and professional',async()=>{
 const f=await fixture(client,{ineligible:true});assert.equal((await f.post({...body,jobId:'forged'})).status,403);assert.equal(f.rows.length,0);
 const g=await fixture(client);assert.equal((await g.post({...body,jobId:'forged'})).status,200);assert.equal(g.rows[0].jobId,'completed-job');
 const q=g.reads.find(x=>x.name==='jobs').q;assert.equal(q.clientId,'c1');assert.equal(q.assignedProId,'p1');assert.equal(q.status,'completed');
});

test('review eligibility rejects ambiguous professional and completed job identities',async()=>{for(const [options,status] of [[{duplicateProfile:true},404],[{duplicateJob:true},403]]){const f=await fixture(client,options);assert.equal((await f.post(body)).status,status);assert.equal(f.writes.length,0);}});

test('completed job ID cannot coerce across BSON and string types',async()=>{const F=await fixture(client,{crossType:true});assert.equal((await F.post(body)).status,403);assert.equal(F.writes.length,0);});
