import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as policies from '../lib/legal-policies.mjs';
const page={_id:'support-doc',slug:'support',title:'Help',content:'Current',revision:'rev1',updatedAt:new Date('2026-12-07T00:00:00Z')};
const version=policies.policyView('support',page).version;
async function fixture({duplicate=false,stale=false,actor={id:'admin',role:'admin'},record=page}={}){
 const writes=[],audits=[];
 const C={findOne:async q=>q._id?.$ne?(duplicate?{_id:'other'}:null):record,
 deleteOne:async q=>{writes.push(q);return {deletedCount:stale?0:1};},
 updateOne:async(q,u)=>{writes.push(q);return {matchedCount:stale?0:1};}};
 const D={collection:()=>C};
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>Response.json(body,{status})},'@/lib/rbac':{requireAdminOrSubAdmin:async()=>actor},'@/lib/audit':{logAudit:async(_d,a)=>audits.push(a),ipFromReq:()=>''},uuid:{v4:()=> 'new-rev'},'@/lib/legal-policies.mjs':policies};
 const ctx=vm.createContext({URL,Response,Date});const m=new vm.SourceTextModule(await readFile(new URL('../app/api/cms/route.js',import.meta.url),'utf8'),{context:ctx});
 await m.link(s=>{const e=deps[s];assert.ok(e,s);return new vm.SyntheticModule(Object.keys(e),function(){for(const [k,v] of Object.entries(e))this.setExport(k,v);},{context:ctx});});await m.evaluate();
 const invoke=(method,slug='support',expectedVersion=version)=>m.namespace[method](new Request('https://example.invalid/?slug='+slug+'&expectedVersion='+expectedVersion,method==='PUT'?{method,body:JSON.stringify({slug,title:'Changed',content:'Changed',expectedVersion})}:{method}));
 return {invoke,writes,audits};
}
test('support reset requires current version, unique record, admin and exact CAS',async()=>{
 for(const [opts,v,status] of [[{},'old',409],[{duplicate:true},version,409],[{actor:null},version,403],[{stale:true},version,409]]){
  const F=await fixture(opts);assert.equal((await F.invoke('DELETE','support',v)).status,status);assert.equal(F.audits.length,0);
 }
 const F=await fixture();assert.equal((await F.invoke('DELETE')).status,200);
 assert.equal(F.writes[0]._id,page._id);assert.equal(F.writes[0].revision,page.revision);assert.equal(F.writes[0].content,page.content);assert.equal(F.audits[0].action,'cms.reset');
});
test('support GET exposes revision; stale save and legal policy reset fail closed',async()=>{
 const F=await fixture();assert.equal((await (await F.invoke('GET')).json()).version,version);
 assert.equal((await F.invoke('PUT','support','old')).status,409);
 assert.equal((await F.invoke('DELETE','terms')).status,400);assert.equal(F.writes.length,0);
});
