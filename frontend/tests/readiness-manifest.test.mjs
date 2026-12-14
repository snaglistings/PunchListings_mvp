import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {needsPolicySession} from '../lib/policy-boundary.mjs';

async function loadRoute(getDb,{backendFailure=false,invalidOpenApi=false,backendUrl='http://127.0.0.1:8001'}={}){
 const context=vm.createContext({
  Response,Promise,setTimeout,clearTimeout,Error,AbortSignal,
  process:{env:{BACKEND_URL:backendUrl}},
  fetch:async(url,options)=>{
   assert.equal(url,`${backendUrl.replace(/\/+$/,'')}/openapi.json`);
   assert.equal(options.cache,'no-store');
   if(backendFailure)throw Error('private backend fixture');
   return Response.json(invalidOpenApi?{}:{openapi:'3.1.0'});
  },
 });
 const mod=new vm.SourceTextModule(await readFile(new URL('../app/api/ready/route.js',import.meta.url),'utf8'),{context});
 await mod.link(async spec=>{
  assert.equal(spec,'@/lib/mongodb');
  return new vm.SyntheticModule(['getDb'],function(){this.setExport('getDb',getDb)},{context});
 });
 await mod.evaluate();return mod.namespace.GET;
}
test('readiness requires both a database ping and a healthy FastAPI response',async()=>{
 let calls=0;
 const GET=await loadRoute(async()=>({command:async(cmd)=>{assert.equal(cmd.ping,1);calls++;}}));
 const res=await GET();assert.equal(res.status,200);assert.equal(calls,1);
 assert.equal(res.headers.get('Cache-Control'),'no-store');
 assert.deepEqual(await res.json(),{ok:true,status:'ready',database:'available',backend:'available'});
});
test('readiness reports a missing backend even when the database is available',async()=>{
 const GET=await loadRoute(async()=>({command:async()=>{}}),{backendFailure:true});
 const res=await GET();const body=await res.json();
 assert.equal(res.status,503);assert.equal(body.database,'available');assert.equal(body.backend,'unavailable');
 assert.equal(body.ok,false);assert.equal(body.status,'not-ready');
 assert.doesNotMatch(JSON.stringify(body),/private backend fixture/);
});
test('readiness fails closed for invalid backend responses and database errors',async()=>{
 const invalid=await loadRoute(async()=>({command:async()=>{}}),{invalidOpenApi:true});
 const invalidResponse=await invalid();assert.equal(invalidResponse.status,503);assert.equal((await invalidResponse.json()).backend,'unavailable');
 const failed=await loadRoute(async()=>{throw Error('private credential fixture');});
 const res=await failed();const body=await res.json();
 assert.equal(res.status,503);assert.equal(body.database,'unavailable');assert.equal(body.backend,'available');
 assert.equal(needsPolicySession('/api/ready','GET'),false);
 assert.equal(needsPolicySession('/api/ready','POST'),true);
 assert.doesNotMatch(JSON.stringify(body),/private credential fixture/);
});
test('readiness never exposes database or backend exception details',async()=>{
 const GET=await loadRoute(async()=>{throw Error('private credential fixture');},{backendFailure:true});
 const res=await GET();assert.equal(res.status,503);const body=await res.json();
 assert.equal(body.database,'unavailable');assert.equal(body.backend,'unavailable');
 assert.doesNotMatch(JSON.stringify(body),/private credential fixture|private backend fixture/);
});
test('readiness uses the configured backend origin and removes a trailing slash',async()=>{
 const GET=await loadRoute(async()=>({command:async()=>{}}),{backendUrl:'http://127.0.0.1:8002/'});
 const response=await GET();assert.equal(response.status,200);
 assert.equal((await response.json()).backend,'available');
});
test('manifest references a real local icon',async()=>{
 const source=await readFile(new URL('../app/manifest.js',import.meta.url),'utf8');
 const {default:manifest}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const m=manifest();assert.equal(m.start_url,'/');assert.equal(m.scope,'/');assert.equal(m.display,'standalone');
 for(const icon of m.icons){assert.match(icon.src,/^\/[a-z0-9-]+\.svg$/);assert.match(await readFile(new URL('../public'+icon.src,import.meta.url),'utf8'),/<svg/);}
});
