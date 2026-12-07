import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
async function fixture(env,response){
 const logs=[],messages=[],calls=[];let constructors=0;
 const context=vm.createContext({process:{env},Buffer,console:{log:(...a)=>messages.push(a.join(' ')),warn:(...a)=>messages.push(a.join(' ')),error:(...a)=>messages.push(a.join(' '))}});
 const m=new vm.SourceTextModule(await readFile(new URL('../lib/email.js',import.meta.url),'utf8'),{context});
 const deps={'./mongodb':{getDb:async()=>({collection:()=>({insertOne:async x=>logs.push(x)})})},resend:{Resend:class{constructor(){constructors++;}emails={send:async p=>{calls.push(p);if(response instanceof Error)throw response;return response;}}}}};
 await m.link(s=>new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v)},{context}));
 await m.evaluate();
 return {send:()=>m.namespace.sendEmail({to:'test@example.test',subject:'Verification',body:'private code 123456',sensitive:true}),logs,messages,calls,constructors:()=>constructors};
}
const configured={APP_ENV:'production',NODE_ENV:'production',EMAIL_PROVIDER_ENABLED:'true',RESEND_API_KEY:'fixture-secret',RESEND_FROM_EMAIL:'sender@example.test'};
test('missing key simulates without constructing provider or returning a message ID',async()=>{
 const f=await fixture({},null);const result=await f.send();
 assert.equal(result.mock,true);assert.equal(result.status,'simulated');assert.equal(result.msgId,null);assert.equal(f.constructors(),0);
});
test('configured key with missing or invalid sender never contacts provider',async()=>{
 for(const sender of ['', 'invalid', 'sender@example.test\nBcc: other@example.test']){
  const f=await fixture({...configured,RESEND_FROM_EMAIL:sender},null);const result=await f.send();
  assert.equal(result.mock,false);assert.equal(result.status,'error');assert.equal(f.calls.length,0);assert.equal(f.constructors(),0);
 }
});
test('provider errors and exceptions are safely categorized without logging secrets or codes',async()=>{
 for(const [response,code] of [[{error:{name:'validation_error',message:'fixture-secret 123456'}},'EMAIL_CONFIGURATION_OR_REQUEST_REJECTED'],[{error:{name:'invalid_api_key'}},'EMAIL_PROVIDER_AUTH_FAILED'],[{error:{name:'rate_limit_exceeded'}},'EMAIL_PROVIDER_LIMIT'],[new Error('fixture-secret 123456'),'EMAIL_PROVIDER_EXCEPTION'],[{data:{id:{}}},'EMAIL_PROVIDER_NO_MESSAGE_ID']]){
  const f=await fixture(configured,response);const result=await f.send();
  assert.equal(result.status,'error');assert.equal(result.failureCode,code);assert.equal(result.msgId,null);
  assert.doesNotMatch(JSON.stringify([f.logs,f.messages]),/fixture-secret|123456/);
 }
});
test('provider acceptance requires nonempty string ID and lazy initialization',async()=>{
 const f=await fixture(configured,{data:{id:'fixture-message'}});assert.equal(f.constructors(),0);
 const result=await f.send();assert.equal(result.status,'sent');assert.equal(result.msgId,'fixture-message');assert.equal(result.mock,false);
 assert.equal(f.constructors(),1);assert.equal(f.calls.length,1);
});

test('direct and outbox provider calls fail closed without explicit production activation',async()=>{for(const override of [{APP_ENV:'staging'},{APP_ENV:'isolated'},{APP_ENV:'development'},{APP_ENV:undefined},{NODE_ENV:'development'},{EMAIL_PROVIDER_ENABLED:'false'},{EMAIL_PROVIDER_ENABLED:undefined}]){const f=await fixture({...configured,...override},{data:{id:'should-not-send'}}),r=await f.send();assert.equal(r.status,'error');assert.equal(r.failureCode,'EMAIL_PROVIDER_DISABLED');assert.equal(f.calls.length,0);assert.equal(f.constructors(),0);}});
