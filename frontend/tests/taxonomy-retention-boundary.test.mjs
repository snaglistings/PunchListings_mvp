import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
async function fixture(path,{actor={id:'admin',role:'admin'},record={_id:'skill-doc',id:'skill'},duplicate=false,stale=false}={}){
 const writes=[];
 const C={findOne:async q=>q._id?.$ne?(duplicate?{_id:'other'}:null):record,updateOne:async(q,u)=>{writes.push({q,u});return {matchedCount:stale?0:1};},deleteOne:async()=>assert.fail('irreversible erasure'),deleteMany:async()=>assert.fail('historical join erasure'),updateMany:async()=>assert.fail('historical reference rewrite')};
 const D={collection:name=>{assert.equal(name,'skills');return C;}};
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(b,status=200)=>Response.json(b,{status})},'@/lib/rbac':{requireAdminOrSubAdmin:async()=>actor},'@/lib/audit':{logAudit:async()=>{},ipFromReq:()=>''},'@/lib/taxonomy':{invalidateTaxonomyCache:()=>{},slugify:v=>v},uuid:{v4:()=> 'fixture'}};
 const context=vm.createContext({Response,URL,Date});
 const mod=new vm.SourceTextModule(await readFile(new URL('../'+path,import.meta.url),'utf8'),{context});
 await mod.link(spec=>{const e=deps[spec];assert.ok(e,spec);return new vm.SyntheticModule(Object.keys(e),function(){for(const [k,v] of Object.entries(e))this.setExport(k,v);},{context});});await mod.evaluate();
 return {writes,invoke:query=>mod.namespace.DELETE(new Request('https://example.invalid/?id=skill'+query),{params:{id:'skill'}})};
}
test('hard skill and industry erasure held without touching historical records',async()=>{
 for(const [path,q] of [['app/api/admin/skills/[id]/route.js','&hard=1'],['app/api/admin/industries/route.js','']]){
  const F=await fixture(path);assert.equal((await F.invoke(q)).status,409);assert.equal(F.writes.length,0);
  const denied=await fixture(path,{actor:null});assert.equal((await denied.invoke(q)).status,403);
 }
});
test('skill deactivation preserves history and targets exact unique revision',async()=>{
 const path='app/api/admin/skills/[id]/route.js';
 const F=await fixture(path);assert.equal((await F.invoke('')).status,200);
 assert.equal(F.writes[0].q._id,'skill-doc');assert.equal(F.writes[0].q.updatedAt,null);assert.equal(F.writes[0].u.$set.active,false);
 const G=await fixture(path,{duplicate:true});assert.equal((await G.invoke('')).status,409);assert.equal(G.writes.length,0);
 const H=await fixture(path,{stale:true});assert.equal((await H.invoke('')).status,409);
});
