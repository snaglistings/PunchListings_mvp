import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import * as workflow from '../lib/document-workflow.mjs';
import * as communication from '../lib/communication-email.mjs';
import * as clients from '../lib/client-documents.mjs';
import * as integrity from '../lib/core-integrity.mjs';
import * as share from '../lib/document-share.mjs';
import * as amounts from '../lib/document-amounts.mjs';
function database(){
 const data={users:[{_id:'client-db',id:'c',role:'client',email:'c@example.test',verifiedEmail:true},{_id:'other-db',id:'other',role:'client'},{_id:'pro-user-db',id:'u',role:'pro',email:'u@example.test'}],pro_profiles:[{_id:'profile-document',id:'p',userId:'u',businessName:'Test Pro'}],quotes:[],invoices:[],leads:[],notifications:[]};
 const eq=(a,b)=>a==null&&b==null||a instanceof Date&&b instanceof Date&&+a===+b||a===b;
 const match=(d,q)=>Object.entries(q).every(([k,v])=>k==='$or'?v.some(x=>match(d,x)):k==='notificationOutbox.userId'?(d.notificationOutbox||[]).some(e=>e.userId===v):v&&typeof v==='object'&&'$in'in v?v.$in.includes(d[k]):v&&typeof v==='object'&&'$ne'in v?!eq(d[k],v.$ne):eq(d[k],v));
 const clone=x=>structuredClone(x);
 let failNotifications=false;
 const db={collection(name){const rows=data[name]??(data[name]=[]);return {
 findOne:async q=>clone(rows.find(d=>match(d,q))||null),
 find:q=>{let a=rows.filter(d=>match(d,q));const cursor={sort:()=>cursor,limit:n=>{a=a.slice(0,n);return cursor;},toArray:async()=>clone(a)};return cursor;},
 insertOne:async d=>{rows.push(clone({...d,_id:d._id||randomUUID()}));return {acknowledged:true};},
 updateOne:async(q,u,o={})=>{if(name==='notifications'&&failNotifications)throw Error('simulated outage');let d=rows.find(x=>match(x,q));if(!d){if(!o.upsert)return {matchedCount:0};d=clone({...q,...u.$setOnInsert});rows.push(d);return {matchedCount:0,upsertedCount:1};}Object.assign(d,clone(u.$set||{}));for(const [k,v] of Object.entries(u.$push||{}))(d[k]??=[]).push(clone(v));for(const [k,v] of Object.entries(u.$pull||{}))d[k]=(d[k]||[]).filter(e=>!match(e,v));for(const k of Object.keys(u.$unset||{}))delete d[k];return {matchedCount:1};},
 updateMany:async(q,u)=>{for(const d of rows.filter(x=>match(x,q)))Object.assign(d,clone(u.$set));return {matchedCount:1};}
 };}};
 return {db,data,fail:v=>{failNotifications=v;}};
}
async function setup(){
 const fixture=database();
 const context=vm.createContext({URL,Request,Response,Date,console});
 const helperSource=await readFile(new URL('../lib/api-helpers.js',import.meta.url),'utf8');
 const totalsSource=helperSource.slice(helperSource.indexOf('export function quoteTotals'),helperSource.indexOf('// Haversine distance'));
 const totalsModule=new vm.SourceTextModule(totalsSource,{context});await totalsModule.link(()=>{});await totalsModule.evaluate();
  const deps={'@/lib/review-recovery.mjs':{flushReviewRecovery:async()=>{}},'@/lib/api-helpers':{db:async()=>fixture.db,json:(b,s=200)=>Response.json(b,{status:s}),stripPwd:d=>{const {_id,...rest}=d;return rest;},quoteTotals:totalsModule.namespace.quoteTotals},'@/lib/jwt':{getUserFromRequest:async req=>{const id=req.headers.get('x-fixture-actor');return id==='u'?{id,role:'pro'}:id==='c'||id==='other'?{id,role:'client'}:null;}},'@/lib/document-amounts.mjs':amounts,'@/lib/document-workflow.mjs':workflow,'@/lib/communication-email.mjs':communication,'@/lib/client-documents.mjs':clients,'@/lib/core-integrity.mjs':integrity,'@/lib/document-share.mjs':share,'@/lib/password-reset-origin.mjs':{documentLinkOrigin:()=> 'https://staging.invalid'},'@/lib/document-delivery-ledger.mjs':{claimDocumentDelivery:async()=>({}),acknowledgeDocumentDelivery:async()=>({}),releaseUnsentDelivery:async()=>{},recordDeliveryHistory:async()=>true,reconcileAcceptedDelivery:async()=>({status:200})},'@/lib/email':{sendEmail:async()=>({status:'sent',msgId:'fixture'})},'@/lib/sms':{sendSms:async()=>({status:'sent',sid:'fixture'})},'@/lib/pdf':{buildDocPdf:async()=>({bytes:Buffer.alloc(0),filename:'fixture.pdf'})},uuid:{v4:randomUUID},'node:crypto':{createHash}};
 const cache=new Map();
 async function call(path,method,actor,body,id){
 if(!cache.has(path)){const src=await readFile(new URL('../app/api/'+path+'/route.js',import.meta.url),'utf8');const m=new vm.SourceTextModule(src,{context});await m.link(s=>{const d=deps[s];if(!d)throw Error('Missing mock '+s);return new vm.SyntheticModule(Object.keys(d),function(){for(const [k,v] of Object.entries(d))this.setExport(k,v);},{context});});await m.evaluate();cache.set(path,m.namespace);}
 const req=new Request('https://example.test/api/'+path,{method,headers:{'x-fixture-actor':actor||'','content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const res=await cache.get(path)[method](req,{params:Promise.resolve({id})});return {status:res.status,body:await res.json()};
 }
 return {...fixture,call};
}
test('registered homeowner lifecycle through actual route handlers',async()=>{
 const {call,data,fail}=await setup();
 const created=await call('quotes','POST','u',{proId:'p',recipientEmail:'c@example.test',lineItems:[{desc:'Labor',qty:2,unitPrice:100}],markup:10,tax:5});
 assert.equal(created.status,200,JSON.stringify(created.body));const q=created.body.quote;
 assert.equal(q.total,231);assert.equal(q.clientId,'c');
 assert.equal((await call('client/documents','GET','c')).body.quotes.length,0);
 fail(true);
 const delivery=await call('pro/documents/deliver','POST','u',{kind:'quotes',id:q.id});assert.equal(delivery.status,200);assert.equal(delivery.body.notified,false);
 assert.equal(data.quotes[0].notificationOutbox.length,1);
 fail(false);
 const notices=await call('notifications','GET','c');assert.equal(notices.status,200);assert.equal(notices.body.length,1);
 assert.equal((await call('notifications','GET','other')).body.length,0);
 assert.equal((await call('notifications/mark-all-read','POST','c',{})).status,200);
 assert.equal((await call('notifications','GET','c')).body[0].read,true);
 let current=(await call('client/documents','GET','c')).body.quotes[0];assert.equal(current.total,231);
 assert.equal((await call('client/documents','GET','other')).body.quotes.length,0);
 assert.equal((await call('quotes/[id]','GET','other',undefined,q.id)).status,404);
 assert.equal((await call('client/documents','POST','other',{kind:'quotes',id:q.id,action:'approve',revision:current.updatedAt})).status,404);
 assert.equal((await call('client/documents','POST','c',{kind:'quotes',id:q.id,action:'modify',note:'Change labor',revision:current.updatedAt})).status,200);
 assert.equal((await call('notifications','GET','u')).body.some(n=>n.title==='Document modification requested'),true);
 const edited=await call('quotes/[id]','PATCH','u',{lineItems:[{desc:'Labor',qty:1,unitPrice:100}]},q.id);assert.equal(edited.status,200);
 current=(await call('client/documents','GET','c')).body.quotes[0];assert.equal(current.total,115.5);assert.ok(current.history.some(h=>h.type==='edit'));
 assert.equal((await call('client/documents','POST','c',{kind:'quotes',id:q.id,action:'approve',revision:current.updatedAt})).status,200);
 assert.equal((await call('client/documents','POST','c',{kind:'quotes',id:q.id,action:'approve',revision:current.updatedAt})).status,409);
 const converted=await call('quotes/[id]/convert','POST','u',{},q.id);assert.equal(converted.status,200,JSON.stringify(converted.body));const inv=converted.body.invoice;
 assert.equal((await call('quotes/[id]/convert','POST','u',{},q.id)).body.invoice.id,inv.id);assert.equal(data.invoices.length,1);
 assert.equal(inv.clientId,'c');assert.equal(inv.total,115.5);assert.equal(inv.status,'unpaid');
 assert.equal((await call('pro/documents/deliver','POST','u',{kind:'invoices',id:inv.id})).status,200);
 const received=(await call('client/documents','GET','c')).body.invoices[0];
 assert.equal((await call('client/documents','POST','c',{kind:'invoices',id:inv.id,action:'approve',revision:received.updatedAt})).status,200);
 assert.equal(data.invoices[0].status,'unpaid');assert.equal(data.invoices[0].total,115.5);
 assert.equal((await call('invoices/[id]/pay','POST','other',{},inv.id)).status,404);
  assert.equal((await call('invoices/[id]/pay','POST','u',{},inv.id)).status,200);
  const repeatedPayment=await call('invoices/[id]/pay','POST','u',{},inv.id);
  assert.equal(repeatedPayment.status,200);assert.equal(repeatedPayment.body.alreadyPaid,true);
  assert.equal(data.invoices[0].history.filter(h=>h.type==='paid').length,1);
 assert.equal((await call('client/documents','GET','c')).body.invoices[0].status,'paid');
});
test('offline capability expires and cannot access linked records',()=>{const s=share.newShareToken(1000);const d={shareTokenHash:s.hash,shareExpiresAt:s.expiresAt};assert.equal(share.validShareToken(d,s.token,1001),true);assert.equal(share.validShareToken(d,s.token,+s.expiresAt),false);assert.equal(share.validShareToken({...d,clientId:'c'},s.token,1001),false);assert.equal(share.validShareToken(d,'wrong',1001),false);});

test('creation and revision reject malformed financial data without mutation',async()=>{
 const {call,data}=await setup();
 for(const kind of ['quotes','invoices']){
  const valid={proId:'p',lineItems:[{desc:'Labor',qty:2,unitPrice:100}],markup:10,tax:5};
  for(const lineItems of [{},[],[null],[{qty:-1,unitPrice:100}],[{qty:1e12,unitPrice:1e12}],[{qty:'Infinity',unitPrice:1}]]){
   assert.equal((await call(kind,'POST','u',{...valid,lineItems})).status,400);
  }
  const created=await call(kind,'POST','u',valid);assert.equal(created.status,200);
  const doc=created.body[kind==='quotes'?'quote':'invoice'];
  const before=structuredClone(data[kind][0]);
  for(const patch of [{lineItems:{}},{lineItems:[null]},{lineItems:[{qty:-1,unitPrice:100}]},{markup:-5},{tax:'Infinity'},{lineItems:[{qty:1e12,unitPrice:1e12}]}]){
   assert.equal((await call(kind+'/[id]','PATCH','u',patch,doc.id)).status,400);
   assert.deepEqual(data[kind][0],before);
  }
 }
});
test('homeowner detail excludes internal document metadata',async()=>{
 const {call,data}=await setup();
 const created=await call('quotes','POST','u',{proId:'p',recipientEmail:'c@example.test',lineItems:[{qty:1,unitPrice:100}]});
 const id=created.body.quote.id;
 await call('pro/documents/deliver','POST','u',{kind:'quotes',id});
 data.quotes[0].shareTokenHash='internal-fixture';
 data.quotes[0].notificationOutbox=[{userId:'c',id:'private-event'}];
 const result=await call('quotes/[id]','GET','c',undefined,id);
 assert.equal(result.status,200);assert.equal(result.body.total,100);
 for(const key of ['shareTokenHash','notificationOutbox','clientEmail','proId','acceptedBy'])assert.equal(Object.hasOwn(result.body,key),false);
 assert.equal((await call('quotes/[id]','GET','other',undefined,id)).status,404);
});

test('duplicate document or professional identity denies private detail, review and sharing',async()=>{
 const {call,data}=await setup();
 const created=await call('quotes','POST','u',{proId:'p',recipientEmail:'c@example.test',lineItems:[{qty:1,unitPrice:100}]});
 assert.equal(created.status,200);
 const id=created.body.quote.id;
 await call('pro/documents/deliver','POST','u',{kind:'quotes',id});
 data.quotes.push({...structuredClone(data.quotes[0]),_id:'duplicate-doc'});
 const before=structuredClone(data.quotes);
 assert.equal((await call('quotes/[id]','GET','u',undefined,id)).status,404);
 assert.equal((await call('quotes/[id]','PATCH','u',{notes:'edited'},id)).status,404);
 assert.equal((await call('client/documents','POST','c',{kind:'quotes',id,action:'approve'})).status,404);
 assert.equal((await call('pro/documents/share','POST','u',{kind:'quotes',id})).status,404);
 assert.deepEqual(data.quotes,before);
 data.quotes.pop();
 data.pro_profiles.push({_id:'other-profile',id:'p',userId:'other'});
 assert.equal((await call('quotes/[id]','GET','u',undefined,id)).status,404);
 assert.equal((await call('quotes/[id]','PATCH','u',{notes:'edited'},id)).status,404);
});
test('revision predicate binds exact document, participant fields and revision',()=>{
 const doc={_id:'doc',id:'logical',proId:'p',clientId:'c',leadId:'l',status:'sent',updatedAt:new Date(),acceptedAt:null};
 assert.deepEqual(workflow.revisionFilter(doc),{_id:doc._id,id:doc.id,proId:'p',clientId:'c',leadId:'l',status:'sent',updatedAt:doc.updatedAt,acceptedAt:null});
 assert.throws(()=>workflow.revisionFilter({...doc,_id:null}));
});

test('alternate document mutations reject duplicated IDs and ambiguous professional listings or creation',async()=>{
 const {call,data}=await setup();
 for(const kind of ['quotes','invoices']){
  const valid={proId:'p',lineItems:[{qty:1,unitPrice:100}]};
  const created=await call(kind,'POST','u',valid);assert.equal(created.status,200);
  const id=created.body[kind==='quotes'?'quote':'invoice'].id;
  data[kind].push({...structuredClone(data[kind][0]),_id:'duplicate-'+kind});
  const before=structuredClone(data[kind]);
  for(const action of kind==='quotes'?['accept','convert']:['accept','pay','unpay']){
   assert.equal((await call(kind+'/[id]/'+action,'POST','u',{},id)).status,404);
  }
  assert.deepEqual(data[kind],before);data[kind].pop();
  data.pro_profiles.push({_id:'ambiguous-profile',id:'p',userId:'other'});
  assert.equal((await call(kind,'GET','u')).status,403);
  assert.equal((await call(kind,'POST','u',valid)).status,403);
  data.pro_profiles.pop();
  assert.equal((await call(kind,'GET','u')).status,200);
 }
});

test('recipient resolution rejects duplicated accounts, emails and leads across document routes',async()=>{
 const {call,data}=await setup(),valid={proId:'p',recipientEmail:'c@example.test',lineItems:[{qty:1,unitPrice:100}]};
 const created=await call('quotes','POST','u',valid);assert.equal(created.status,200);
 const id=created.body.quote.id;
 assert.equal((await call('pro/documents/deliver','POST','u',{kind:'quotes',id})).status,200);
 data.users.push({_id:'duplicate-client',id:'c',role:'pro',email:'different@example.test'});
 assert.equal((await call('quotes','POST','u',valid)).status,400);
 assert.equal((await call('quotes/[id]','GET','c',undefined,id)).status,404);
 assert.equal((await call('client/documents','GET','c')).body.quotes.length,0);
 assert.equal((await call('client/documents','POST','c',{kind:'quotes',id,action:'approve'})).status,404);
 data.users.pop();
 data.users.push({_id:'duplicate-email',id:'alternate',role:'client',email:'c@example.test',verifiedEmail:true});
 assert.equal((await call('invoices','POST','u',valid)).status,400);data.users.pop();
 data.leads.push({_id:'lead-db',id:'lead',clientId:'c',revealedBy:['p']},{_id:'other-lead',id:'lead',clientId:'other',revealedBy:[]});
 assert.equal((await call('quotes','POST','u',{...valid,leadId:'lead'})).status,400);
 data.leads.pop();
 assert.equal((await call('quotes','POST','u',{...valid,leadId:'lead'})).status,200);
});

test('both quote approval routes persist one bound email intent and reject ambiguous professional identity',async()=>{
 for(const route of ['client/documents','quotes/[id]/accept']){
  const {call,data}=await setup();
  const created=await call('quotes','POST','u',{proId:'p',recipientEmail:'c@example.test',lineItems:[{qty:1,unitPrice:100}]});assert.equal(created.status,200);
  const id=created.body.quote.id;
  await call('pro/documents/deliver','POST','u',{kind:'quotes',id});
  const revision=(await call('client/documents','GET','c')).body.quotes[0].updatedAt,body={kind:'quotes',id,action:'approve',revision};
  data.pro_profiles.push({_id:'duplicate',id:'p',userId:'foreign'});
  assert.equal((await call(route,'POST','c',body,id)).status,409);assert.equal(data.quotes[0].quoteEmailIntent,undefined);
  data.pro_profiles.pop();assert.equal((await call(route,'POST','c',body,id)).status,200);
  const intent=structuredClone(data.quotes[0].quoteEmailIntent);
  assert.equal(intent.userId,'u');assert.equal(intent.userDocumentId,'pro-user-db');assert.equal(intent.proDocumentId,'profile-document');assert.equal(intent.clientDocumentId,'client-db');
  await call(route,'POST','c',body,id);assert.deepEqual(data.quotes[0].quoteEmailIntent,intent);
 }
});

test('first dashboard quote delivery records a recipient-bound email intent once',async()=>{const {call,data}=await setup();const created=await call('quotes','POST','u',{proId:'p',recipientEmail:'c@example.test',lineItems:[{qty:1,unitPrice:100}]});const id=created.body.quote.id;assert.equal((await call('pro/documents/deliver','POST','u',{kind:'quotes',id})).status,200);const intent=structuredClone(data.quotes[0].communicationEmailIntent);assert.equal(intent.name,'quote-received');assert.equal(intent.userDocumentId,'client-db');await call('pro/documents/deliver','POST','u',{kind:'quotes',id});assert.deepEqual(data.quotes[0].communicationEmailIntent,intent);});
test('homeowner can decline a delivered quote and declined quotes are terminal',async()=>{
 const {call,data}=await setup();
 const created=await call('quotes','POST','u',{proId:'p',recipientEmail:'c@example.test',lineItems:[{desc:'Labor',qty:1,unitPrice:100}]});
 assert.equal(created.status,200);
 const id=created.body.quote.id;
 assert.equal((await call('pro/documents/deliver','POST','u',{kind:'quotes',id})).status,200);
 const current=(await call('client/documents','GET','c')).body.quotes[0];
 assert.equal((await call('client/documents','POST','other',{kind:'quotes',id,action:'decline',revision:current.updatedAt})).status,404);
 assert.equal((await call('client/documents','POST','c',{kind:'quotes',id,action:'decline',revision:'stale'})).status,409);
 const declined=await call('client/documents','POST','c',{kind:'quotes',id,action:'decline',note:'The estimate exceeds my budget',revision:current.updatedAt});
 assert.equal(declined.status,200);
 const stored=data.quotes[0];
 assert.equal(stored.status,'declined');
 assert.equal(stored.reviewStatus,'declined');
 assert.ok(stored.history.some(h=>h.type==='declined'&&h.note==='The estimate exceeds my budget'));
 const visible=(await call('client/documents','GET','c')).body.quotes[0];
 assert.equal(visible.canReview,false);
 assert.ok(visible.history.some(h=>h.type==='declined'&&h.note==='The estimate exceeds my budget'));
 assert.equal((await call('client/documents','POST','c',{kind:'quotes',id,action:'approve',revision:visible.updatedAt})).status,409);
 assert.equal((await call('quotes/[id]','PATCH','u',{notes:'reopen'},id)).status,409);
 assert.equal((await call('pro/documents/deliver','POST','u',{kind:'quotes',id})).status,409);
 assert.equal((await call('quotes/[id]/send','POST','u',{channel:'link'},id)).status,409);
 assert.equal(data.notifications.some(n=>n.userId==='u'&&n.title==='Estimate declined'),true);
});
