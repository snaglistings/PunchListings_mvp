import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {passwordResetOrigin} from '../lib/password-reset-origin.mjs';
import {ownsPro} from '../lib/core-integrity.mjs';

async function load(path, deps, env = {}) {
 const context = vm.createContext({process:{env},console:{log(){},error(){},warn(){}},Buffer,Date,URL,Request});
 const module = new vm.SourceTextModule(await readFile(new URL('../'+path,import.meta.url),'utf8'),{context});
 await module.link(spec=>{
  const values=deps[spec]; if(!values)throw Error('Unexpected import: '+spec);
  return new vm.SyntheticModule(Object.keys(values),function(){for(const [k,v] of Object.entries(values))this.setExport(k,v)},{context});
 });
 await module.evaluate(); return module.namespace;
}
async function fixture(kind, mode, actor={id:'owner',role:'pro'}, origin='https://example.test'){
 const logs=[],writes=[],calls=[];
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
 },configured?{RESEND_API_KEY:'fixture-only',RESEND_FROM_EMAIL:'sender@example.test'}:{});
 const document={id:'doc',proId:'pro',clientName:'Test',total:100};
 const D={collection:name=>({findOne:async()=>name==='pro_profiles'?{id:'pro',userId:'owner',businessName:'Fixture'}:document,updateOne:async(...args)=>writes.push(args)})};
 const api=await load('app/api/'+kind+'/[id]/send/route.js',{
  '@/lib/password-reset-origin.mjs':{passwordResetOrigin},
  '@/lib/jwt':{getUserFromRequest:async()=>actor},
  '@/lib/core-integrity.mjs':{ownsPro},
  '@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>({body,status})},
  '@/lib/email':{sendEmail:mode==='utility-throws'?async()=>{throw Error('utility failure')}:email.sendEmail},
  '@/lib/sms':{sendSms:async()=>({sid:'fixture-sms',status:'queued',mock:true})},
  '@/lib/pdf':{buildDocPdf:async()=>({bytes:new Uint8Array([1]),filename:'fixture.pdf'})},
  uuid:{v4:()=> 'fixture-history'},
 },{APP_ORIGIN:origin,NODE_ENV:'production'});
 const send=(channel='email')=>api.POST(new Request('https://example.test/api',{method:'POST',headers:{host:'untrusted.test','x-forwarded-host':'untrusted.test','x-forwarded-proto':'http','content-type':'application/json'},body:JSON.stringify({channel,to:'recipient@example.test',actorId:'spoofed'})}),{params:Promise.resolve({id:'doc'})});
 return {send,writes,logs,calls};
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
