import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as leadPurchases from '../lib/lead-purchase-ledger.mjs';
import * as discrepancies from '../lib/financial-discrepancies.mjs';
import * as boost from '../lib/boost-ledger.mjs';
import * as refund from '../lib/refund-ledger.mjs';
import * as referral from '../lib/referral-ledger.mjs';
import * as core from '../lib/core-integrity.mjs';
import * as catalog from '../lib/trade-catalog.mjs';
import * as noteOwnership from '../lib/note-ownership.mjs';
import * as verification from '../lib/account-verification.mjs';
import * as chat from '../lib/chat-security.mjs';
import * as schedule from '../lib/schedule-security.mjs';
import * as lifecycle from '../lib/lifecycle-email.mjs';
import * as communication from '../lib/communication-email.mjs';
import * as disputeValidation from '../lib/dispute-validation.mjs';

async function route(path,actor,records={},options={}){
 const writes=[];
 const rows=Object.fromEntries(Object.entries(records).map(([name,list])=>[name,list.map((row,i)=>({_id:name+'-'+i,...row}))]));
 const match=(row,q)=>Object.entries(q).every(([k,v])=>k==='$or'?v.some(x=>match(row,x)):v&&typeof v==='object'&&'$ne' in v?row[k]!==v.$ne:row[k]===v);
 const D={collection:name=>({
  findOne:async q=> (rows[name]||[]).find(row=>match(row,q))||null,
  find:q=>{const a=(rows[name]||[]).filter(row=>match(row,q));return {sort(){return this},limit(n){a.splice(n);return this},toArray:async()=>a};},
  updateOne:async (...args)=>{writes.push([name,...args]);return {matchedCount:options.stale?0:1}},
  updateMany:async (...args)=>{writes.push([name,...args]);return {matchedCount:1}},
  insertOne:async (...args)=>{writes.push([name,...args])},
  deleteOne:async (...args)=>{writes.push([name,...args])},
 })};
 const ctx=vm.createContext({URL,Date,console,Response,Request,TextEncoder,ReadableStream,setInterval,clearInterval});
 const source=await readFile(new URL('../app/api/'+path+'/route.js',import.meta.url),'utf8');
 const m=new vm.SourceTextModule(source,{context:ctx});
 const deps={
 '@/lib/core-integrity.mjs':core,
 '@/lib/chat-security.mjs':chat,
 '@/lib/schedule-security.mjs':schedule,
 '@/lib/lifecycle-email.mjs':lifecycle,
 '@/lib/communication-email.mjs':communication,
 '@/lib/dispute-validation.mjs':disputeValidation,
 '@/lib/chat-events':{broadcastToRoom:()=>{},chatEmitter:{on(){},off(){}}},
 '@/lib/zips':{ZIPS:{'30301':{lat:33.75,lng:-84.39}}},
 '@/lib/trade-catalog.mjs':catalog,
 '@/lib/note-ownership.mjs':noteOwnership,
 '@/lib/lead-purchase-ledger.mjs':leadPurchases,
 '@/lib/referral-ledger.mjs':referral,
 '@/lib/refund-ledger.mjs':refund,
 '@/lib/boost-ledger.mjs':boost,
 '@/lib/financial-discrepancies.mjs':discrepancies,
 '@/lib/account-verification.mjs':verification,
 // Ownership checks must run even where live providers are permitted.
 '@/lib/provider-safety.mjs':{isLiveProviderAllowed:()=>true,assertLiveProviderAllowed:()=>{}},
  '@/lib/google-places-provider.mjs':{
   PlacesError:class PlacesError extends Error {},
   placesConfig:()=>({mode:'mock'}),
   fetchPlacesReviews:async()=>({mocked:true,place:{},reviews:[]}),
   searchPlaces:async()=>({mocked:true,places:[]}),
   toPlacesErrorResponse:error=>({status:503,body:{code:error?.code||'PLACES_UNAVAILABLE'}}),
  },
  '@/lib/google-oauth-state.mjs':{readOAuthJson:async req=>req.json()},
 '@/lib/jwt':{getUserFromRequest:async()=>actor},
 '@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>({body,status}),stripPwd:x=>x,homeProScore:()=>0},
 '@/lib/mongodb':{getDb:async()=>D},
 '@/lib/rbac':{requireAdmin:async()=>actor?.role==='admin'?actor:null},
 '@/lib/email':{sendEmail:async()=>{}},
 '@/lib/realtime':{publishLeadEvent:()=>{}},
 '@/lib/sms':{sendLeadNotificationSms:async()=>{}},
 '@/lib/queue':{getQueue:()=>({add:async()=>{}})},
 '@/lib/queue-bootstrap':{bootQueueWorkers:()=>{}},
 '@/lib/guarantee':{SLA:{},evaluateRefund:()=>{throw Error('Unauthorized request reached refund evaluator');}},
 'uuid':{v4:()=> 'fixture'},
 'node:crypto':{randomUUID:()=> 'fixture'},
 };
 await m.link(async spec=>{
  const values=deps[spec];if(!values)throw Error('Unexpected dependency '+spec);
  return new vm.SyntheticModule(Object.keys(values),function(){for(const [k,v] of Object.entries(values))this.setExport(k,v)}, {context:ctx});
 });
 await m.evaluate();return {api:m.namespace,writes};
}
const req=body=>new Request('https://example.test/api',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
const params=id=>({params:Promise.resolve({id})});
test('settings denies non-admin before writes',async()=>{
 const {api,writes}=await route('settings',{id:'c',role:'client'});
 assert.equal((await api.PUT(req({siteName:'X'}))).status,403);assert.equal(writes.length,0);
});
test('settings accepts admin branding labels and rejects injected keys',async()=>{
 const {api,writes}=await route('settings',{id:'a',role:'admin'},{settings:[{id:'global',headerLabels:{findPros:'Find'}}]});
 assert.equal((await api.PUT(req({headerLabels:{findPros:'Search'}}))).status,200);
 assert.equal(writes[0][2].$set.headerLabels.findPros,'Search');
 assert.equal((await api.PUT(req({'headerLabels.secret':'x'}))).status,400);assert.equal(writes.length,1);
});
test('profile update denies another professional and strips protected fields',async()=>{
 const records={pro_profiles:[{id:'p',userId:'u'}]};
 const denied=await route('pros/[id]',{id:'other',role:'pro'},records);
 assert.equal((await denied.api.PUT(req({credits:999}),params('p'))).status,403);assert.equal(denied.writes.length,0);
 const owner=await route('pros/[id]',{id:'u',role:'pro'},records);
 assert.equal((await owner.api.PUT(req({credits:999,hourlyRate:80,avatarUrl:'https://example.test/a'}),params('u'))).status,200);
 assert.deepEqual(JSON.parse(JSON.stringify(owner.writes[0][1])),{_id:'pro_profiles-0',id:'p',userId:'u'});assert.equal(owner.writes[0][2].$set.hourlyRate,80);assert.equal(owner.writes[0][2].$set.credits,undefined);
});
test('job detail hides private fields from guests and returns them to owner',async()=>{
 const records={jobs:[{id:'j',clientId:'c',status:'open',address:'private'}]};
 const guest=await route('jobs/[id]',null,records);
 assert.equal((await guest.api.GET(req({}),params('j'))).body.address,undefined);
 const owner=await route('jobs/[id]',{id:'c',role:'client'},records);
 assert.equal((await owner.api.GET(req({}),params('j'))).body.address,'private');
 assert.equal((await guest.api.PATCH(req({status:'completed'}),params('j'))).status,403);assert.equal(guest.writes.length,0);
});
test('notification read constrains mutation to actor',async()=>{
 const guest=await route('notifications/[id]/read',null);
 assert.equal((await guest.api.PATCH(req({}),params('n'))).status,401);assert.equal(guest.writes.length,0);
 const records={notifications:[{id:'n',userId:'u',read:false}]};
 const owner=await route('notifications/[id]/read',{id:'u',role:'client'},records);
 assert.equal((await owner.api.PATCH(req({}),params('n'))).status,200);
 assert.equal(owner.writes[0][1].userId,'u');assert.equal(owner.writes[0][1]._id,'notifications-0');
 for(const [actor,data] of [[{id:'u',role:'client'},{}],[{id:'other',role:'client'},records],[{id:'u',role:'client'},{notifications:[...records.notifications,...records.notifications]}]]){
  const denied=await route('notifications/[id]/read',actor,data);assert.equal((await denied.api.PATCH(req({}),params('n'))).status,404);assert.equal(denied.writes.length,0);
 }
});

test('lead reveal denies impersonation before any accounting write',async()=>{
 const {api,writes}=await route('leads/[id]/reveal',{id:'other',role:'pro'},{pro_profiles:[{id:'p',userId:'u'}]});
 assert.equal((await api.POST(req({proId:'p'}),params('l'))).status,403);assert.equal(writes.length,0);
});
test('private note deletion denies cross-account access',async()=>{
 const {api,writes}=await route('pro/notes/[id]',{id:'other',role:'pro'},{pro_notes:[{id:'n',proId:'p'}],pro_profiles:[{id:'p',userId:'u'}]});
 assert.equal((await api.DELETE(req({}),params('n'))).status,404);assert.equal(writes.length,0);
});
test('public project omits financial and address details',async()=>{
 const {api}=await route('pro/projects/[id]/public',null,{pro_projects:[{id:'p',budget:100,actualPrice:200,address:{street:'private',city:'Atlanta'},images:[{url:'https://example.test/image',privateNote:'secret'}]}]});
 const result=await api.GET(req({}),params('p'));
 assert.equal(result.status,200);assert.equal(result.body.project.budget,undefined);assert.equal(result.body.project.address.street,undefined);assert.equal(result.body.project.images[0].privateNote,undefined);
});


test('Google review preview denies guest and cross-account access without deleting legacy rows',async()=>{
 const records={pro_profiles:[{id:'p',userId:'owner'}]};
 for(const actor of [null,{id:'other',role:'pro'},{id:'owner',role:'client'}]){
  const {api,writes}=await route('pros/[id]/google-reviews-import',actor,records);
  assert.equal((await api.POST(req({placeId:'fixture'}),params('p'))).status,404);
  assert.equal(writes.length,0);
  assert.equal(api.DELETE,undefined);
 }
});

test('Google review preview is transient and never changes native reviews or profile aggregates',async()=>{
 const historical={id:'historical-google',source:'google',comment:'preserve this row',rating:2};
 const profile={id:'p',userId:'owner',rating:4.5,reviewsCount:7};
 const records={pro_profiles:[profile],reviews:[historical]};
 const {api,writes}=await route('pros/[id]/google-reviews-import',{id:'owner',role:'pro'},records);
 const result=await api.POST(req({placeId:'fixture'}),params('p'));
 assert.equal(result.status,200);
 assert.equal(result.body.ok,true);
 assert.equal(result.body.mocked,true);
 assert.equal(writes.length,0);
 assert.deepEqual(records.reviews,[historical]);
 assert.equal(profile.rating,4.5);
 assert.equal(profile.reviewsCount,7);
});

test('authenticated address and business lookup uses the shared synthetic adapter',async()=>{
 const {api,writes}=await route('google/places/search',{id:'owner',role:'client'});
 for(const kind of ['address','business']){
  const response=await api.POST(req({query:'fixture',kind}));
  assert.equal(response.status,200);
  assert.equal(response.body.mocked,true);
 }
 assert.equal(writes.length,0);
});


test('dispute detail rejects outsiders and administrative mutation rejects participants',async()=>{
 const records={disputes:[{id:'d',clientId:'c',proId:'p'}],pro_profiles:[{id:'p',userId:'owner'}]};
 for(const actor of [null,{id:'other',role:'client'},{id:'other',role:'pro'}]){
  const {api,writes}=await route('disputes/[id]',actor,records);
  assert.equal((await api.GET(req({}),params('d'))).status,actor?404:401);
  assert.equal((await api.PATCH(req({status:'closed'}),params('d'))).status,403);
  assert.equal(writes.length,0);
 }
 const {api,writes}=await route('disputes/[id]',{id:'c',role:'client'},records);
 assert.equal((await api.GET(req({}),params('d'))).status,200);
 assert.equal((await api.PATCH(req({status:'closed'}),params('d'))).status,403);
 assert.equal(writes.length,0);
});
test('dispute creation denies forged participant linkage',async()=>{
 const records={leads:[{id:'l',clientId:'c',revealedBy:['p']}],pro_profiles:[{id:'p',userId:'owner'}]};
 const {api,writes}=await route('disputes',{id:'other',role:'client'},records);
 assert.equal((await api.POST(req({leadId:'l',clientId:'c',proId:'p',subject:'s',description:'d'}))).status,404);
 assert.equal(writes.length,0);
});
test('referral history is private and unsafe redemption fails closed',async()=>{
 const records={pro_profiles:[{id:'p',userId:'owner'}]};
 const {api,writes}=await route('credits/referral',{id:'other',role:'pro'},records);
 assert.equal((await api.GET(new Request('https://example.test/api?proId=p'))).status,404);
 assert.equal((await api.POST(req({code:'x',newProId:'p'}))).status,404);
 assert.equal(writes.length,0);
});

 test('credit history, recharge and legacy purchase deny foreign professionals',async()=>{
 const records={pro_profiles:[{id:'p',userId:'owner'}]};
 for(const path of ['credits/history','credits/auto-recharge','credits/purchase','credits/coupon-apply']){
  const {api,writes}=await route(path,{id:'other',role:'pro'},records);
  if(api.GET)assert.equal((await api.GET(new Request('https://example.test/api?proId=p'))).status,404);
  if(api.POST)assert.equal((await api.POST(req({proId:'p',enabled:true,credits:100}))).status,404);
  assert.equal(writes.length,0);
 }
});

test('referral reconciliation reporting denies non-admins',async()=>{
 for(const actor of [null,{id:'p',role:'pro'},{id:'s',role:'subAdmin'}]){
  const {api,writes}=await route('admin/referral-reconciliation',actor);
  assert.equal((await api.GET(new Request('https://example.test/api'))).status,403);
  assert.equal(writes.length,0);
 }
});

test('legacy refund processing rejects cross-account, guest, client, injected identifier and inline overrides before writes',async()=>{
 const records={pro_profiles:[{id:'p',userId:'owner'}]};
 for(const [actor,body,status] of [[null,{proId:'p'},401],[{id:'other',role:'pro'},{proId:'p'},403],[{id:'owner',role:'client'},{proId:'p'},403],[{id:'owner',role:'pro'},{proId:{$ne:null}},400],[{id:'owner',role:'pro'},{proId:'p',adminOverride:{refundCredits:1000}},403],[{id:'a',role:'admin'},{proId:'p',adminOverride:{refundCredits:1000}},403]]){
  const {api,writes}=await route('leads/[id]/refund/process',actor,records);
  assert.equal((await api.POST(req(body),params('l'))).status,status);
  assert.equal(writes.length,0);
 }
});

test('boost balance and purchase deny guest and foreign accounts before writes',async()=>{for(const actor of [null,{id:'foreign',role:'pro'},{id:'owner',role:'client'}]){const {api,writes}=await route('pro/boost',actor,{pro_profiles:[{id:'p',userId:'owner',credits:20}]});assert.equal((await api.GET(new Request('https://example.test/api?proId=p'))).status,404);assert.equal((await api.POST(req({proId:'p'}))).status,404);assert.equal(writes.length,0);}});

test('financial review snapshot rejects non-admins before writes',async()=>{for(const actor of [null,{id:'p',role:'pro'},{id:'s',role:'subAdmin'}]){const {api,writes}=await route('admin/referral-reconciliation',actor);assert.equal((await api.POST(req({action:'snapshot'}))).status,403);assert.equal(writes.length,0);}});

test('historical review cursor preserves literal values and rejects unsupported categories',async()=>{let query;const D={collection:()=>({find:q=>{query=q;return {sort(){return this},limit(){return this},async toArray(){return [{_id:'a'},{_id:'b'}]}}}})};const result=await discrepancies.historicalPage(D,'refund',{after:'$literal-id',limit:1});assert.deepEqual(query.$and[1],{$expr:{$gt:['$_id',{$literal:'$literal-id'}]}});assert.equal(result.next,'a');assert.equal(result.hasMore,true);await assert.rejects(discrepancies.historicalPage(D,'__proto__'));});

test('historical export rejects unauthorized and invalid requests',async()=>{for(const actor of [null,{id:'p',role:'pro'},{id:'s',role:'subAdmin'}]){const {api,writes}=await route('admin/referral-reconciliation',actor);assert.equal((await api.GET(new Request('https://example.test/api?historical=payment'))).status,403);assert.equal(writes.length,0);}const {api,writes}=await route('admin/referral-reconciliation',{id:'a',role:'admin'});assert.equal((await api.GET(new Request('https://example.test/api?historical=invalid'))).status,400);assert.equal((await api.GET(new Request('https://example.test/api?historical=refund&after=invalid'))).status,400);assert.equal(writes.length,0);});

test('professional activity and guarantee history enforce account ownership before financial reads',async()=>{
 const records={pro_profiles:[{id:'p',userId:'owner'}]};
 for(const path of ['pro/activity','pro/guarantees']){
  for(const [actor,status] of [[null,401],[{id:'foreign',role:'pro'},404],[{id:'owner',role:'client'},404]]){
   const {api,writes}=await route(path,actor,records);
   assert.equal((await api.GET(new Request('https://example.test/api?proId=p'))).status,status);
   assert.equal(writes.length,0);
  }
 }
});
test('review snapshot requires an explicit valid operation identifier',async()=>{
 const {api,writes}=await route('admin/referral-reconciliation',{id:'a',role:'admin'});
 assert.equal((await api.POST(req({action:'snapshot'}))).status,400);
 assert.equal((await api.POST(req({action:'snapshot',operationId:{$ne:null}}))).status,400);
 assert.equal(writes.length,0);
});

test('lead capacity is capped at five and preserves lower configured limits',()=>{assert.equal(leadPurchases.leadCap({maxBuyers:99}),5);assert.equal(leadPurchases.leadCap({maxBuyers:3}),3);assert.equal(leadPurchases.leadCap({maxBuyers:-1}),5);assert.deepEqual(leadPurchases.safeLead({id:'l',leadPurchaseSlots:{x:1},leadPurchaseHeldCount:1}),{id:'l'});});

test('lead expiration is restricted to administrators before bulk mutation',async()=>{for(const actor of [null,{id:'p',role:'pro'},{id:'c',role:'client'},{id:'m',role:'moderator'}]){const {api,writes}=await route('leads/expire',actor);assert.equal((await api.POST(req({}))).status,403);assert.equal((await api.GET(new Request('https://example.test/api'))).status,403);assert.equal(writes.length,0);}for(const role of ['admin','subAdmin']){const {api,writes}=await route('leads/expire',{id:'a',role});assert.equal((await api.POST(req({}))).status,200);assert.equal(writes.length,1);assert.deepEqual(JSON.parse(JSON.stringify(writes[0][1].leadPurchaseHeldCount)),{$in:[null,0]});}});

test('profile mutation rejects duplicate and alias collisions and reports stale exact record',async()=>{
 const actor={id:'u',role:'pro'},profile={id:'p',userId:'u'};
 for(const other of [{id:'p',userId:'u'},{id:'p',userId:'other'},{id:'q',userId:'u'},{id:'u',userId:'other'}]){
  const x=await route('pros/[id]',actor,{pro_profiles:[profile,other]});
  assert.equal((await x.api.PUT(req({businessName:'x'}),params('p'))).status,403);
  assert.equal((await x.api.PATCH(req({skillIds:[]}),params('p'))).status,403);assert.equal(x.writes.length,0);
 }
 const stale=await route('pros/[id]',actor,{pro_profiles:[profile]},{stale:true});
 assert.equal((await stale.api.PUT(req({businessName:'x'}),params('u'))).status,409);
 assert.deepEqual(JSON.parse(JSON.stringify(stale.writes[0][1])),{_id:'pro_profiles-0',id:'p',userId:'u'});
});

test('canonical profile qualifications cannot introduce a cross-trade skill or implicit automatic permission',async()=>{
 const actor={id:'u',role:'pro'},profile={id:'p',userId:'u',taxonomyVersion:1,qualifications:[{tradeId:'t',skillIds:['s']}],autoMatch:{enabled:false,selections:[]}};
 const records={pro_profiles:[profile],services:[{id:'t',slug:'t'},{id:'other',slug:'other'}],skills:[{id:'s',serviceId:'t'},{id:'foreign',serviceId:'other'}]};
 const x=await route('pros/[id]',actor,records);
 assert.equal((await x.api.PUT(req({qualifications:[{tradeId:'t',skillIds:['foreign']}]}),params('p'))).status,422);
 assert.equal((await x.api.PUT(req({autoMatch:{enabled:true,radiusMiles:10,maxCreditCost:5,selections:[]}}),params('p'))).status,422);
 assert.equal((await x.api.PUT(req({skillIds:['foreign']}),params('p'))).status,409);
 assert.equal(x.writes.length,0);
});

test('disputes deny ambiguous profiles, leads and records before mutation',async()=>{
 const body={leadId:'l',clientId:'c',proId:'p',subject:'s',description:'d'},lead={id:'l',clientId:'c',revealedBy:['p']},profile={id:'p',userId:'u'},d={id:'d',clientId:'c',proId:'p',status:'open'};
 for(const records of [{leads:[lead,lead],pro_profiles:[profile]},{leads:[lead],pro_profiles:[profile,{id:'p',userId:'foreign'}]}]){
  const x=await route('disputes',{id:'c',role:'client'},records);assert.equal((await x.api.POST(req(body))).status,404);assert.equal(x.writes.length,0);
 }
 const x=await route('disputes/[id]',{id:'u',role:'pro'},{disputes:[d],pro_profiles:[profile,{id:'q',userId:'u'}]});
 assert.equal((await x.api.GET(req({}),params('d'))).status,404);
 const a=await route('disputes/[id]',{id:'a',role:'admin'},{disputes:[d,d]});
 assert.equal((await a.api.PATCH(req({status:'resolved'}),params('d'))).status,404);assert.equal(a.writes.length,0);
 const stale=await route('disputes/[id]',{id:'a',role:'admin'},{disputes:[d]},{stale:true});
 assert.equal((await stale.api.PATCH(req({status:'resolved'}),params('d'))).status,409);
 assert.equal(stale.writes.length,1);assert.equal(stale.writes[0][1]._id,'disputes-0');assert.equal(stale.writes[0][1].status,'open');
});

test('new dispute records durable opened intent with exact professional binding',async()=>{
 const x=await route('disputes',{id:'c',role:'client'},{leads:[{id:'l',clientId:'c',revealedBy:['p']}],pro_profiles:[{id:'p',userId:'u'}]});
 assert.equal((await x.api.POST(req({leadId:'l',clientId:'c',proId:'p',subject:'s',description:'d'}))).status,200);
 const d=x.writes[0][1];assert.equal(d.disputeEmailVersion,1);assert.equal(d.disputeEmailProfileId,'pro_profiles-0');assert.equal(d.disputeEmailProUserId,'u');assert.equal(d.disputeEmailEvents[0].name,'dispute-opened');
});


test('map locations cannot be unlocked using untrusted account IDs or ambiguous records',async()=>{
 const records={jobs:[{id:'map-job',clientId:'c',assignedProId:'p',zip:'30301',status:'open'},{id:'map-lead',leadId:'l',zip:'30301',status:'open'}],pro_profiles:[{id:'p',userId:'u'}],leads:[{id:'l',revealedBy:['p']}]};
 const query=new Request('https://example.test/api/map/jobs?proId=p&clientId=c');
 for(const actor of [null,{id:'other',role:'client'},{id:'other',role:'pro'}]){
  const {api}=await route('map/jobs',actor,records);const response=await api.GET(query);assert.equal(response.status,200);assert.equal(response.body.length,2);assert.ok(response.body.every(j=>j.location_locked));
 }
 const owner=await route('map/jobs',{id:'c',role:'client'},records);const own=await owner.api.GET(query);assert.equal(own.body[0].location_locked,false);assert.equal(own.body[1].location_locked,true);
 const pro=await route('map/jobs',{id:'u',role:'pro'},records);assert.ok((await pro.api.GET(query)).body.every(j=>!j.location_locked));
 const ambiguous={...records,leads:[...records.leads,{id:'l',revealedBy:[]}],jobs:[...records.jobs,{id:'map-job',status:'closed'}]};
 const blocked=await route('map/jobs',{id:'u',role:'pro'},ambiguous);assert.ok((await blocked.api.GET(query)).body.every(j=>j.location_locked));
});

const roomParams=roomId=>({params:Promise.resolve({roomId})});
test('chat participant and sender identifiers cannot authorize reads, sends, archive or typing',async()=>{const records={users:[{id:'a',role:'client'},{id:'b',role:'pro'},{id:'x',role:'client'}],chat_rooms:[{id:'r',participants:['a','b'],leadId:null}]};for(const actor of [null,{id:'x',role:'client'},{id:'b',role:'pro'}]){for(const [path,method,request] of [['chat/messages','POST',req({roomId:'r',senderId:'a',senderRole:'client',text:'test'})],['chat/rooms/[roomId]/archive','PATCH',req({userId:'a',archived:true})],['chat/rooms/[roomId]/typing','POST',req({userId:'a',typing:true})],['chat/rooms/[roomId]/messages','GET',new Request('https://example.test/api?userId=a')],['chat/rooms/[roomId]/stream','GET',new Request('https://example.test/api?userId=a')]]){const {api,writes}=await route(path,actor,records);assert.equal((await api[method](request,roomParams('r'))).status,403,path);assert.equal(writes.length,0);}}const owner=await route('chat/rooms/[roomId]/messages',{id:'a',role:'client'},records);assert.equal((await owner.api.GET(new Request('https://example.test/api?userId=a'),roomParams('r'))).status,200);assert.equal(owner.writes.length,1);});

test('chat authorized members read and update only their own read state; duplicate room and missing room route parameter deny',async()=>{
 const records={users:[{id:'a',role:'client'},{id:'b',role:'pro'},{id:'x',role:'client'}],chat_rooms:[{id:'r',participants:['a','b'],leadId:null}],chat_messages:[{id:'m',roomId:'r',senderId:'b',text:'fixture'}]};
 for(const actor of [{id:'a',role:'client'},{id:'b',role:'pro'}]){
  const {api,writes}=await route('chat/rooms/[roomId]/messages',actor,records);const r=await api.GET(new Request('https://example.test/api?userId='+actor.id),roomParams('r'));
  assert.equal(r.status,200);assert.equal(r.body.length,1);assert.equal(writes.length,1);assert.equal(writes[0][0],'chat_messages');assert.equal(writes[0][1].roomId,'r');assert.equal(writes[0][1].senderId.$ne,actor.id);assert.equal(writes[0][2].$addToSet.readBy,actor.id);
 }
 for(const [data,param] of [[{...records,chat_rooms:[...records.chat_rooms,{id:'r',participants:['a','x'],leadId:null}]},roomParams('r')],[records,params('r')],[records,roomParams('missing')]]){
  const {api,writes}=await route('chat/rooms/[roomId]/messages',{id:'a',role:'client'},data);assert.equal((await api.GET(new Request('https://example.test/api?userId=a'),param)).status,403);assert.equal(writes.length,0);
 }
 const outsider=await route('chat/rooms/[roomId]/messages',{id:'x',role:'client'},records);assert.equal((await outsider.api.GET(new Request('https://example.test/api?userId=x'),roomParams('r'))).status,403);assert.equal(outsider.writes.length,0);
});


test('job mutations reject duplicate job and professional identity and persist completion intent atomically',async()=>{
 const actor={id:'c',role:'client'},records={jobs:[{id:'j',clientId:'c',assignedProId:'p',status:'assigned'}],pro_profiles:[{id:'p',userId:'u'}],users:[{id:'c',role:'client'},{id:'u',role:'pro'}]};
 for(const bad of [{...records,jobs:[...records.jobs,{id:'j',clientId:'other'}]},{...records,pro_profiles:[...records.pro_profiles,{id:'p',userId:'other'}]}]){const x=await route('jobs/[id]',actor,bad);assert.ok([404,409].includes((await x.api.PATCH(req({status:'completed'}),params('j'))).status));assert.equal(x.writes.length,0);}
 const good=await route('jobs/[id]',actor,records);assert.equal((await good.api.PATCH(req({status:'completed'}),params('j'))).status,200);const write=good.writes[0];assert.equal(write[1]._id,'jobs-0');assert.equal(write[2].$set.status,'completed');assert.deepEqual(write[2].$set.lifecycleEmailIntent.names,['job-completed','review-request']);assert.equal(write[2].$set.lifecycleEmailIntent.proDocumentId,'pro_profiles-0');
});

test('authenticated chat send persists exact email intent without exposing it in the message',async()=>{const records={users:[{id:'a',role:'client'},{id:'b',role:'pro'}],chat_rooms:[{id:'r',participants:['a','b'],leadId:null}]};const x=await route('chat/messages',{id:'a',role:'client'},records);const r=await x.api.POST(req({roomId:'r',senderId:'a',text:'fixture'}));assert.equal(r.status,200);assert.equal(r.body.message.communicationEmailIntent,undefined);const m=x.writes.find(w=>w[0]==='chat_messages')[1];assert.equal(m.communicationEmailIntent.userDocumentId,'users-1');assert.equal(m.communicationEmailIntent.roomDocumentId,'chat_rooms-0');});
