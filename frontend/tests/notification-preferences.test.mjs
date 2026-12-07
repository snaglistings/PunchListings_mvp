import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as prefs from '../lib/notification-preferences.mjs';
import * as receipts from '../lib/payment-receipt-email.mjs';
import * as templates from '../lib/transactional-templates.mjs';
test('all 23 templates render only HTTPS same-origin links and escape supplied names',()=>{
 assert.equal(Object.keys(templates.templates).length,23);
 for(const name of ['job-hired','job-cancelled','appointment-confirmed','appointment-reminder','job-completed','review-request','quote-received','job-match','new-message'])assert.ok(Object.hasOwn(templates.templates,name));
 for(const name of Object.keys(templates.templates)){
  const m=templates.renderTemplate(name,{firstName:'<script>',path:'/account'},'https://example.test');
  assert.ok(m.subject&&m.text.includes('https://example.test/account'));
  assert.ok(m.html.includes('&lt;script&gt;'));assert.ok(!m.html.includes('<script>'));
 }
 for(const path of ['//outside.test','https://outside.test','/\\outside.test'])assert.throws(()=>templates.renderTemplate('credit-purchase',{path},'https://example.test'));
 assert.throws(()=>templates.renderTemplate('credit-purchase',{path:'/account'},'http://example.test'));
});
test('preference allowlist is opt-in only and cannot modify security or account fields',()=>{
 const v=prefs.readEmailPreferences({emailPreferences:{'credit-purchase':true,'new-message':'true','password-reset':true}});
 assert.equal(v['credit-purchase'],true);assert.equal(v['new-message'],false);assert.equal(v['password-reset'],undefined);
 for(const invalid of [null,[],{'password-reset':false},{userId:'other'},{'credit-purchase':1},{'emailPreferences.credit-purchase':true},JSON.parse('{"__proto__":true}')])assert.equal(prefs.emailPreferencePatch(invalid),null);
 assert.deepEqual(prefs.emailPreferencePatch({'credit-purchase':false}),{'emailPreferences.credit-purchase':false});
});
async function load(path,bindings,env={}){
 const context=vm.createContext({process:{env},URL,Response});
 const m=new vm.SourceTextModule(await readFile(new URL('../app/api/'+path+'/route.js',import.meta.url),'utf8'),{context});
 await m.link(name=>{const b=bindings[name];if(!b)throw Error('Unexpected import '+name);return new vm.SyntheticModule(Object.keys(b),function(){for(const [k,v] of Object.entries(b))this.setExport(k,v)},{context});});
 await m.evaluate();return m.namespace;
}
test('preference endpoint rejects duplicate/suspended accounts and exact stale mutations',async()=>{
 const u={_id:'account-doc',id:'owner',email:'owner@example.test',role:'pro',status:'active',tokenVersion:2};
 let actor={...u},rows=[u],matchedCount=1,writes=[];
 const D={collection:()=>({find:q=>{assert.deepEqual(q,{id:'owner'});return {limit:()=>({toArray:async()=>rows})};},updateOne:async(q,p)=>{writes.push([q,p]);return {matchedCount};}})};
 const api=await load('notifications/email-preferences',{'@/lib/mongodb':{getDb:async()=>D},'@/lib/jwt':{getUserFromRequest:async()=>actor},'@/lib/api-helpers':{json:(body,status=200)=>({body,status})},'@/lib/notification-preferences.mjs':prefs});
 const request=body=>({json:async()=>body});
 assert.equal((await api.GET({})).status,200);
 assert.equal((await api.PATCH(request({'credit-purchase':true}))).status,200);
 assert.deepEqual(writes[0][0],{_id:u._id,id:u.id,role:u.role,email:u.email,status:u.status,tokenVersion:2});
 assert.equal((await api.PATCH(request({role:'admin'}))).status,400);
 matchedCount=0;assert.equal((await api.PATCH(request({'credit-purchase':false}))).status,409);
 rows=[u,{...u,_id:'duplicate'}];assert.equal((await api.PATCH(request({'credit-purchase':true}))).status,404);
 rows=[{...u,status:'suspended'}];assert.equal((await api.GET({})).status,404);
 actor=null;assert.equal((await api.PATCH(request({'credit-purchase':true}))).status,401);assert.equal(writes.length,2);
});
test('scheduler rejects wrong secret and cannot deliver outside explicit production activation',async()=>{
 const flags={APP_ENV:'production',NODE_ENV:'production',TRANSACTIONAL_EMAIL_ENABLED:'true',PAYMENT_RECEIPT_EMAIL_ENABLED:'true',RESEND_API_KEY:'synthetic',RESEND_FROM_EMAIL:'test@example.test',APP_ORIGIN:'https://example.test'};
 assert.equal(receipts.receiptDeliveryEnabled(flags),true);
 for(const bad of [{APP_ENV:'staging'},{APP_ENV:'isolated'},{NODE_ENV:'development'},{PAYMENT_RECEIPT_EMAIL_ENABLED:'false'},{RESEND_API_KEY:''},{APP_ORIGIN:'http://example.test'}])assert.equal(receipts.receiptDeliveryEnabled({...flags,...bad}),false);
 const secret='s'.repeat(40);
 const api=await load('internal/payment-receipt-worker',{'next/server':{NextResponse:{json:(body,{status=200}={})=>({body,status})}},'@/lib/mongodb':{getDb:async()=>{throw Error('DB must not be called');}},'@/lib/email':{sendEmail:async()=>{throw Error('provider must not be called');}},'@/lib/payment-receipt-email.mjs':{...receipts,receiptDeliveryEnabled:()=>false},'@/lib/transactional-templates.mjs':templates},{EMAIL_SCHEDULER_SECRET:secret});
 const req=token=>({headers:{get:()=>token}});
 assert.equal((await api.POST(req('Bearer wrong'))).status,403);
 assert.equal((await api.POST(req('Bearer '+secret))).body.disabled,true);
});

test('global transport disable prevents scheduler claims even with worker flags enabled',async()=>{
 const secret='s'.repeat(40);
 const api=await load('internal/payment-receipt-worker',{'next/server':{NextResponse:{json:(body,{status=200}={})=>({body,status})}},'@/lib/mongodb':{getDb:async()=>{throw Error('DB must not be called');}},'@/lib/email':{sendEmail:async()=>{throw Error('provider must not be called');}},'@/lib/payment-receipt-email.mjs':{...receipts,receiptDeliveryEnabled:()=>true},'@/lib/transactional-templates.mjs':templates},{EMAIL_SCHEDULER_SECRET:secret,EMAIL_PROVIDER_ENABLED:'false'});
 const r=await api.POST({headers:{get:()=> 'Bearer '+secret}});assert.equal(r.status,200);assert.equal(r.body.disabled,true);assert.equal(r.body.processed,0);
});
