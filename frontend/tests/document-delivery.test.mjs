import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {documentLinkOrigin} from '../lib/password-reset-origin.mjs';
import * as workflow from '../lib/document-workflow.mjs';
import * as delivery from '../lib/document-delivery-ledger.mjs';

async function load(path, deps, env = {}) {
 const context = vm.createContext({process:{env},console:{log(){},error(){},warn(){}},Buffer,Date,URL,Request});
 const module = new vm.SourceTextModule(await readFile(new URL('../'+path,import.meta.url),'utf8'),{context});
 await module.link(spec=>{
  const values=deps[spec]; if(!values)throw Error('Unexpected import: '+spec);
  return new vm.SyntheticModule(Object.keys(values),function(){for(const [k,v] of Object.entries(values))this.setExport(k,v)},{context});
 });
 await module.evaluate(); return module.namespace;
}
async function fixture(kind, mode, actor={id:'owner',role:'pro'}, origin='https://example.test', options={}){
 const logs=[],writes=[],calls=[],smsCalls=[],ledger=new Map();let stale=!!options.stale;
 const configured=mode!=='missing';
 const email=await load('lib/email.js',{
  './mongodb':{getDb:async()=>({collection:()=>({insertOne:async log=>logs.push(log)})})},
  resend:{Resend:class{emails={send:async payload=>{
   calls.push(payload);
   if(mode==='thrown')throw Error('provider failure');
   if(mode==='returned')return {error:{message:'rejected'}};
   if(mode==='no-id')return {data:{}};
   return {data:{id:'fixture-message'}};
  }}}},
 },configured?{APP_ENV:'production',NODE_ENV:'production',EMAIL_PROVIDER_ENABLED:'true',RESEND_API_KEY:'fixture-only',RESEND_FROM_EMAIL:'sender@example.test',...options.emailEnv}:{});
 const document={_id:'doc-db',id:'doc',proId:'pro',clientName:'Test',total:100};
 const profile={_id:'pro-db',id:'pro',userId:'owner',businessName:'Fixture'};
 const D={collection:name=>name==='document_deliveries'?{
 insertOne:async row=>{if(ledger.has(row._id))throw Object.assign(Error('duplicate'),{code:11000});ledger.set(row._id,structuredClone(row));},
 findOne:async q=>structuredClone(ledger.get(q._id)),
 updateOne:async(q,u)=>{const row=ledger.get(q._id);if(!row||row.state!==q.state||row.token!==q.token)return {matchedCount:0};Object.assign(row,structuredClone(u.$set));return {matchedCount:1};}
 }:({findOne:async q=>{
  if(q._id?.$ne)return name==='pro_profiles'?(options.duplicateProfile?{...profile,_id:'other-pro'}:null):(options.duplicateDocument?{...document,_id:'other-doc'}:null);
  if(name==='pro_profiles')return q.userId&&q.userId!==profile.userId?null:profile;
  return document;
 },updateOne:async(...args)=>{const [query,update]=args;
 if(update.$set?.deliveryRetentionRequired===true){if(options.removedBeforeClaim)return {matchedCount:0};document.deliveryRetentionRequired=true;return {matchedCount:1};}
 writes.push(args);
 if(stale||document.history?.some(h=>h.id===query['history.id']?.$ne))return {matchedCount:0};
 Object.assign(document,update.$set||{});if(update.$push?.history)(document.history??=[]).push(update.$push.history);
 return {matchedCount:1};}})};
 const api=await load('app/api/'+kind+'/[id]/send/route.js',{
  '@/lib/password-reset-origin.mjs':{documentLinkOrigin},
  '@/lib/jwt':{getUserFromRequest:async()=>actor},
  '@/lib/document-workflow.mjs':workflow,
  '@/lib/document-delivery-ledger.mjs':delivery,
  '@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>({body,status})},
  '@/lib/email':{sendEmail:mode==='utility-throws'?async()=>{throw Error('utility failure')}:email.sendEmail},
  '@/lib/sms':{sendSms:async payload=>{smsCalls.push(payload);return {sid:'fixture-sms',status:'queued',mock:true};}},
  '@/lib/pdf':{buildDocPdf:async()=>({bytes:new Uint8Array([1]),filename:'fixture.pdf'})},
  uuid:{v4:()=> 'fixture-history'},
 },{APP_ORIGIN:origin,NODE_ENV:'production'});
 const send=(channel='email',overrides={})=>api.POST(new Request('https://example.test/api',{method:'POST',headers:{host:'untrusted.test','x-forwarded-host':'untrusted.test','x-forwarded-proto':'http','content-type':'application/json'},body:JSON.stringify({channel,to:'recipient@example.test',actorId:'spoofed',...overrides})}),{params:Promise.resolve({id:'doc'})});
 return {send,writes,logs,calls,smsCalls,ledger,document,setStale:v=>{stale=v;}};
}
for(const kind of ['invoices','quotes']){
 for(const [mode,status] of [['returned',502],['thrown',502],['missing',503],['no-id',502],['utility-throws',502],['success',200]]){
  test(kind+' email '+mode,async()=>{
   const f=await fixture(kind,mode);const res=await f.send();
   assert.equal(res.status,status);assert.equal(f.writes.length,status===200?1:0);
   if(status===200){assert.equal(res.body.ok,true);assert.equal(f.writes[0][1].$push.history.actorId,'owner');assert.equal(f.writes[0][1].$push.history.messageId,'fixture-message');assert.ok(f.writes[0][1].$set.lastSentAt);}
   else assert.ok(res.body.error);
   if(mode==='missing')assert.equal(f.calls.length,0);
   if(['returned','thrown','no-id'].includes(mode))assert.equal(f.logs[0].status,'error');
  });
 }
 test(kind+' denies non-owner before sending',async()=>{const f=await fixture(kind,'success',{id:'other',role:'pro'});assert.equal((await f.send()).status,403);assert.equal(f.calls.length,0);assert.equal(f.writes.length,0);});
 test(kind+' link behavior preserved',async()=>{const f=await fixture(kind,'missing');assert.equal((await f.send('link')).status,200);assert.equal(f.calls.length,0);assert.equal(f.writes.length,1);});
 test(kind+' SMS mock behavior preserved',async()=>{const f=await fixture(kind,'missing');assert.equal((await f.send('sms')).status,200);assert.equal(f.calls.length,0);assert.equal(f.writes[0][1].$push.history.provider,'mock');assert.equal(f.writes[0][1].$push.history.type,'sms_simulated');assert.equal(f.writes[0][1].$set,undefined);});
}

for(const kind of ['invoices','quotes']){
 test(kind+' ignores untrusted host and protocol headers',async()=>{const f=await fixture(kind,'success');const res=await f.send('link');assert.equal(res.status,200);assert.match(res.body.shareUrl,/^https:\/\/example\.test\/share\//);});
 test(kind+' fails closed without configured origin',async()=>{const f=await fixture(kind,'success',{id:'owner',role:'pro'},'');assert.equal((await f.send()).status,503);assert.equal(f.calls.length,0);assert.equal(f.writes.length,0);});
}

for(const kind of ['invoices','quotes']){
 test(kind+' ambiguous record or profile blocks delivery before provider invocation',async()=>{
  for(const options of [{duplicateDocument:true},{duplicateProfile:true}]){
   const f=await fixture(kind,'success',{id:'owner',role:'pro'},'https://example.test',options);
   assert.ok([403,404].includes((await f.send()).status));
   assert.equal(f.calls.length,0);assert.equal(f.writes.length,0);
  }
 });
 test(kind+' stale delivery history is not reported as success',async()=>{
  const f=await fixture(kind,'success',{id:'owner',role:'pro'},'https://example.test',{stale:true});
  assert.equal((await f.send()).status,409);assert.equal(f.calls.length,1);
  assert.equal(f.writes[0][0]._id,'doc-db');assert.equal(f.writes[0][0].proId,'pro');
 });
}

for(const kind of ['invoices','quotes']){
 test(kind+' durable acceptance survives stale history and retries without provider replay',async()=>{
  const f=await fixture(kind,'success',{id:'owner',role:'pro'},'https://example.test',{stale:true});
  assert.equal((await f.send()).status,409);assert.equal(f.calls.length,1);
  const record=[...f.ledger.values()][0];assert.equal(record.state,'accepted');assert.equal(record.receipt.msgId,'fixture-message');
  f.setStale(false);
  assert.equal((await f.send()).status,200);assert.equal((await f.send()).status,200);
  assert.equal(f.calls.length,1);assert.equal(f.document.history.length,1);
 });
 test(kind+' concurrent identical sends invoke provider at most once',async()=>{
  const f=await fixture(kind,'success');
  const results=await Promise.all([f.send(),f.send(),f.send()]);
  assert.ok(results.some(r=>r.status===200));assert.ok(results.every(r=>[200,409].includes(r.status)));
  assert.equal(f.calls.length,1);assert.equal(f.document.history.length,1);
 });
 test(kind+' uncertain delivery is not retried automatically',async()=>{
  const f=await fixture(kind,'thrown');
  assert.equal((await f.send()).status,502);assert.equal((await f.send()).status,409);
  assert.equal(f.calls.length,1);assert.equal([...f.ledger.values()][0].state,'calling');
 });
}

// Preserve the established HTTP response contract before any durable claim or provider call.
for(const kind of ['invoices','quotes']){
 for(const [channel,error] of [['email','recipient email required'],['sms','recipient phone required']]){
  test(kind+' '+channel+' missing recipient returns channel-specific error without side effects',async()=>{
   const f=await fixture(kind,'success');
   for(const to of [undefined,'','   ']){
    const res=await f.send(channel,{to});
    assert.equal(res.status,400);
    assert.equal(res.body.error,error);
   }
   assert.equal(f.ledger.size,0);
   assert.equal(f.calls.length,0);
   assert.equal(f.smsCalls.length,0);
   assert.equal(f.logs.length,0);
   assert.equal(f.writes.length,0);
  });
 }
}

for(const kind of ['invoices','quotes']){
 test(kind+' controlled resend requires an accepted matching prior delivery and deduplicates its own request',async()=>{
  const f=await fixture(kind,'success');
  const initial=await f.send();assert.equal(initial.status,200);
  const resend={resendOf:initial.body.deliveryId,resendKey:'deliberate-send-0001'};
  assert.equal((await f.send('email',{...resend,to:'different@example.test'})).status,409);
  assert.equal((await f.send('email',{...resend,resendKey:'short'})).status,400);
  assert.equal(f.calls.length,1);
  assert.equal((await f.send('email',resend)).status,200);
  assert.equal((await f.send('email',resend)).status,200);
  assert.equal(f.calls.length,2);assert.equal(f.document.history.length,2);
 });
 test(kind+' accepted receipt repairs stale history without contacting provider',async()=>{
  const f=await fixture(kind,'success',{id:'owner',role:'pro'},'https://example.test',{stale:true});
  assert.equal((await f.send()).status,409);
  const id=[...f.ledger.keys()][0];f.setStale(false);
  assert.equal((await f.send('email',{reconcileDeliveryId:id})).status,200);
  assert.equal((await f.send('email',{reconcileDeliveryId:id})).status,200);
  assert.equal(f.calls.length,1);assert.equal(f.document.history.length,1);
 });
 test(kind+' unknown receipt blocks reconciliation and controlled resend',async()=>{
  const f=await fixture(kind,'thrown');
  assert.equal((await f.send()).status,502);
  const id=[...f.ledger.keys()][0];
  assert.equal((await f.send('email',{reconcileDeliveryId:id})).status,409);
  assert.equal((await f.send('email',{resendOf:id,resendKey:'deliberate-send-0002'})).status,409);
  assert.equal(f.calls.length,1);assert.equal(f.document.history,undefined);
 });
}

for(const kind of ['invoices','quotes']){
 test(kind+' disabled provider leaves unsent claim retryable',async()=>{
 const f=await fixture(kind,'success',{id:'owner',role:'pro'},'https://example.test',{emailEnv:{EMAIL_PROVIDER_ENABLED:'false'}});
 for(let i=0;i<2;i++){assert.equal((await f.send()).status,503);assert.equal(f.calls.length,0);assert.equal(f.writes.length,0);assert.equal(f.ledger.size,1);assert.equal([...f.ledger.values()][0].state,'retryable');}
 });
}

test('historical delivery fingerprint collision cannot transfer accepted receipt to a different BSON identity',async()=>{
 const hex='0123456789abcdef01234567',oid={_bsontype:'ObjectId',toHexString:()=>hex,toString:()=>hex,equals:()=>true};
 const actor={id:'owner',role:'pro'},doc={_id:hex,id:'doc',proId:'pro'},req={channel:'email',to:'recipient@example.test'};
 const rows=new Map();
 const D={collection:()=>({updateOne:async()=>({matchedCount:1}),insertOne:async r=>{if(rows.has(r._id))throw Object.assign(Error('duplicate'),{code:11000});rows.set(r._id,r);},findOne:async q=>rows.get(q._id)})};
 const first=await delivery.claimDocumentDelivery(D,'quotes',doc,actor,req);
 first.record.state='accepted';first.record.receipt={msgId:'receipt',mock:false};first.record.acceptedAt=new Date();
 const replacement={...doc,_id:oid};
 await assert.rejects(delivery.claimDocumentDelivery(D,'quotes',replacement,actor,req),/identity conflict/);
 assert.equal((await delivery.reconcileAcceptedDelivery(D,'quotes',replacement,actor,first.record._id)).status,404);
 assert.equal(rows.size,1);
});

for(const kind of ['quotes','invoices']){
 test(kind+' deleted before retention claim cannot dispatch or create receipt',async()=>{
  const f=await fixture(kind,'success',{id:'owner',role:'pro'},'https://example.test',{removedBeforeClaim:true});
  assert.equal((await f.send()).status,409);assert.equal(f.calls.length,0);assert.equal(f.ledger.size,0);
 });
 test(kind+' uncertain delivery retains document for reconciliation',async()=>{
  const f=await fixture(kind,'thrown');assert.equal((await f.send()).status,502);
  assert.equal(f.document.deliveryRetentionRequired,true);assert.equal(f.ledger.size,1);
 });
}
