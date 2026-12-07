import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as catalog from '../lib/service-catalog.mjs';
import {readServiceCatalog} from '../lib/service-catalog.mjs';
const service={id:'s1',name:'Plumbing',slug:'plumbing'};
test('service catalog accepts valid arrays and genuine empty catalogs',async()=>{
 assert.deepEqual(await readServiceCatalog(Response.json([service])),[service]);
 assert.deepEqual(await readServiceCatalog(Response.json([])),[]);
});
test('service catalog rejects HTTP failures even if body is an array',async()=>{
 await assert.rejects(readServiceCatalog(Response.json({error:'offline'},{status:500})),/HTTP 500/);
 await assert.rejects(readServiceCatalog(Response.json([service],{status:503})),/HTTP 503/);
});
test('service catalog rejects invalid response shapes and invalid JSON',async()=>{
 for(const body of [{error:'offline'},null,[null],[{id:'',name:'Plumbing',slug:'plumbing'}],[{id:'s1',name:'Plumbing'}]])await assert.rejects(readServiceCatalog(Response.json(body)),/Invalid service catalog/);
 await assert.rejects(readServiceCatalog(new Response('<html>error</html>')));
});

test('duplicate service identity is not a valid catalog',async()=>{
 for(const rows of [[service,{...service,slug:'other'}],[service,{...service,id:'other'}]])await assert.rejects(readServiceCatalog(Response.json(rows)),/duplicate identity/);
});
async function endpoint(path,{rows=[service],error=null,industry={id:'industry'}}={}){
 const D={collection:()=>({findOne:async()=>industry})};
 const deps={'@/lib/api-helpers':{db:async()=>{if(error)throw error;return D;},json:(b,s=200)=>Response.json(b,{status:s})},'@/lib/taxonomy':{listServices:async()=>rows},'@/lib/service-catalog.mjs':catalog};
 const context=vm.createContext({URL,Response,console:{error(){}}});
 const mod=new vm.SourceTextModule(await readFile(new URL('../'+path,import.meta.url),'utf8'),{context});
 await mod.link(s=>{assert.ok(deps[s],s);return new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v);},{context});});
 await mod.evaluate();
 return mod.namespace.GET(new Request('https://example.invalid/api/services'),{params:{industryId:'industry'}});
}
for(const path of ['app/api/services/route.js','app/api/services/[industryId]/route.js']){
 test(path+' rejects malformed and duplicate stored rows without false success',async()=>{
  for(const rows of [{error:'offline'},[null],[service,service]]){
   const response=await endpoint(path,{rows});assert.equal(response.status,503);
   assert.deepEqual(await response.json(),{error:'Service catalog unavailable'});
  }
  for(const rows of [[],[service]]){const response=await endpoint(path,{rows});assert.equal(response.status,200);assert.deepEqual(await response.json(),rows);}
 });
 test(path+' sanitizes internal errors and distinguishes unavailable database',async()=>{
  for(const [name,status] of [['MongoNetworkError',503],['Error',500]]){
   const error=Object.assign(new Error('private internal diagnostic'),{name});
   const response=await endpoint(path,{error});assert.equal(response.status,status);
   assert.deepEqual(await response.json(),{error:'Service catalog unavailable'});
  }
 });
}
