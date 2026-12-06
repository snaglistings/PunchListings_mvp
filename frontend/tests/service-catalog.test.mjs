import test from 'node:test';
import assert from 'node:assert/strict';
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
