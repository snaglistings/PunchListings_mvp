import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../app/api/credits/checkout/status/[sessionId]/route.js',import.meta.url),'utf8');
async function fixture(fetcher){
 const calls=[];
 const context=vm.createContext({Response,Headers,AbortSignal,process:{env:{BACKEND_URL:'https://untrusted.example',NEXT_PUBLIC_BACKEND_URL:'https://public.example'}},fetch:async(...args)=>{calls.push(args);return fetcher(...args);}});
 const mod=new vm.SourceTextModule(source,{context});await mod.link(()=>{throw Error('Unexpected dependency');});await mod.evaluate();
 return {calls,call:(id)=>mod.namespace.GET({headers:new Headers({authorization:'Bearer synthetic',cookie:'session=synthetic',host:'untrusted.example','x-forwarded-host':'untrusted.example','x-private':'secret'})},{params:Promise.resolve({sessionId:id})})};
}
test('native status fallback uses fixed loopback, credential allowlist, no cache and no redirects',async()=>{
 const f=await fixture(async()=>Response.json({error:'professional account required'},{status:403}));
 const r=await f.call('cs_test_fixture');assert.equal(r.status,403);assert.equal(r.headers.get('cache-control'),'no-store');
 assert.equal((await r.json()).error,'professional account required');
 const [url,opts]=f.calls[0];assert.equal(url,'http://127.0.0.1:8001/api/credits/checkout/status/cs_test_fixture');
 assert.deepEqual([...opts.headers.entries()],[['authorization','Bearer synthetic'],['cookie','session=synthetic']]);
 assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');assert.equal(opts.method,'GET');
});
test('native status fallback rejects invalid path without dispatch',async()=>{
 const f=await fixture(async()=>{throw Error('must not dispatch');});
 for(const id of ['','../webhook','%2f','a?b','a#b','a/b','a'.repeat(256),null])assert.equal((await f.call(id)).status,400);
 assert.equal(f.calls.length,0);
});
test('native status fallback preserves owned response and not-found status',async()=>{
 for(const [status,body] of [[200,{ok:true,paymentStatus:'pending'}],[404,{error:'transaction not found'}]]){
  const f=await fixture(async()=>Response.json(body,{status}));const r=await f.call('cs_test_fixture');
  assert.equal(r.status,status);assert.deepEqual(await r.json(),body);assert.equal(r.headers.get('cache-control'),'no-store');
 }
});
test('native status fallback fails closed on network, redirect and non-JSON responses',async()=>{
 for(const fetcher of [async()=>{throw Error('private detail');},async()=>new Response(null,{status:302,headers:{location:'https://untrusted.example'}}),async()=>new Response('<html>error</html>',{status:200})]){
  const f=await fixture(fetcher);const r=await f.call('cs_test_fixture');assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:'Payment status unavailable'});
 }
});
