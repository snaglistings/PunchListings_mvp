import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as binding from '../lib/session-record-binding.mjs';
const original={_id:'original',id:'client',email:'client@example.invalid',role:'client',status:'active',tokenVersion:1};
async function fixture({replacement=false,missing=false}={}){
 const writes=[],policy={slug:'terms',version:'v1'},patch={acceptedTos:{at:new Date(),version:'v1'}};
 let reads=0;
 const D={collection:()=>({updateOne:async(q,u)=>{writes.push({q,u});return {matchedCount:replacement?0:1}}})};
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(b,s=200)=>Response.json(b,{status:s})},'@/lib/jwt':{extractToken:()=>true,getSessionUser:async(_r,_d,opts)=>{assert.equal(opts.includeRecordId,true);reads++;return missing?{...original,_id:undefined}:reads>1?{...original,_id:'replacement',...patch}:original;}},'@/lib/session-record-binding.mjs':binding,'@/lib/legal-policies.mjs':{currentPolicies:async()=>[policy],acceptanceStatus:()=>[],acceptancePatch:()=>patch,archivePolicies:async()=>{},hasCurrentAcceptance:u=>!!u.acceptedTos,acceptanceEvidenceToPreserve:()=>[],POLICY_FIELDS:{terms:'acceptedTos'}}};
 const context=vm.createContext({URL,Response,Date});
 const m=new vm.SourceTextModule(await readFile(new URL('../app/api/legal/route.js',import.meta.url),'utf8'),{context});
 await m.link(s=>{const d=deps[s];assert.ok(d,s);return new vm.SyntheticModule(Object.keys(d),function(){for(const [k,v] of Object.entries(d))this.setExport(k,v);},{context});});await m.evaluate();
 const response=await m.namespace.POST(new Request('https://example.invalid/api/legal',{method:'POST',body:'{}'}));
 return {response,writes};
}
test('voluntary acceptance binds conditional write to exact record, status, role, email and version',async()=>{
 const f=await fixture();assert.equal(f.response.status,200);
 const q=f.writes[0].q;
 for(const k of ['_id','id','email','role','status','tokenVersion'])assert.equal(q[k],original[k]);
});
test('replacement record cannot satisfy retry success and missing identity cannot write',async()=>{
 const f=await fixture({replacement:true});assert.equal(f.response.status,409);assert.equal(f.writes[0].q._id,'original');
 const g=await fixture({missing:true});assert.equal(g.response.status,401);assert.equal(g.writes.length,0);
});
