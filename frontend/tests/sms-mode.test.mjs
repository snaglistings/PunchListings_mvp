import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
test('configured credentials never initiate SMS in mock/default mode',async()=>{
 for(const env of [{},{TWILIO_MODE:'mock',SMS_LIVE_APPROVED:'true'},{TWILIO_MODE:'live',SMS_LIVE_APPROVED:'false'}]){
  const logs=[];let calls=0;
  const context=vm.createContext({process:{env:{TWILIO_ACCOUNT_SID:'fixture',TWILIO_AUTH_TOKEN:'fixture',TWILIO_FROM_NUMBER:'+15005550006',...env}},console:{log(){},warn(){},error(){}},require(){calls++;throw Error('unexpected provider load')}});
  const mod=new vm.SourceTextModule(await readFile(new URL('../lib/sms.js',import.meta.url),'utf8'),{context});
  const deps={
   './mongodb':{getDb:async()=>({collection:()=>({insertOne:async x=>logs.push(x)})})},
   './provider-safety.mjs':{assertLiveProviderAllowed:()=>{throw Error('live provider guard reached');}},
  };
  await mod.link(spec=>{
   const values=deps[spec];if(!values)throw Error('Unexpected dependency '+spec);
   return new vm.SyntheticModule(Object.keys(values),function(){for(const [k,v] of Object.entries(values))this.setExport(k,v);},{context});
  });
  await mod.evaluate();
  const result=await mod.namespace.sendSms({to:'+14045550123',body:'fixture code 123456',sensitive:true});
  assert.equal(calls,0);assert.equal(result.mock,true);assert.equal(result.body,undefined);
  assert.equal(logs[0].body,'[verification content redacted]');
 }
});
