import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {needsPolicySession} from '../lib/policy-boundary.mjs';

async function loadRoute(getDb){
 const context=vm.createContext({Response,Promise,setTimeout,clearTimeout,Error});
 const mod=new vm.SourceTextModule(await readFile(new URL('../app/api/ready/route.js',import.meta.url),'utf8'),{context});
 await mod.link(async spec=>{
  assert.equal(spec,'@/lib/mongodb');
  return new vm.SyntheticModule(['getDb'],function(){this.setExport('getDb',getDb)},{context});
 });
 await mod.evaluate();return mod.namespace.GET;
}
test('readiness performs an actual database ping and is not cached',async()=>{
 let calls=0;
 const GET=await loadRoute(async()=>({command:async(cmd)=>{assert.equal(cmd.ping,1);calls++;}}));
 const res=await GET();assert.equal(res.status,200);assert.equal(calls,1);
 assert.equal(res.headers.get('Cache-Control'),'no-store');
 assert.equal((await res.json()).database,'available');
});
test('readiness fails closed and never exposes connection details',async()=>{
 const GET=await loadRoute(async()=>{throw Error('private credential fixture');});
 const res=await GET();assert.equal(res.status,503);assert.equal((await res.json()).database,'unavailable');
 assert.equal(needsPolicySession('/api/ready','GET'),false);
 assert.equal(needsPolicySession('/api/ready','POST'),true);
});
test('manifest references a real local icon',async()=>{
 const source=await readFile(new URL('../app/manifest.js',import.meta.url),'utf8');
 const {default:manifest}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const m=manifest();assert.equal(m.start_url,'/');assert.equal(m.scope,'/');assert.equal(m.display,'standalone');
 for(const icon of m.icons){assert.match(icon.src,/^\/[a-z0-9-]+\.svg$/);assert.match(await readFile(new URL('../public'+icon.src,import.meta.url),'utf8'),/<svg/);}
});
