import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {accountRecordBinding} from '../lib/session-record-binding.mjs';
import * as av from '../lib/account-verification.mjs';
import {uniqueIdentity} from '../lib/document-workflow.mjs';
import {uniqueProfile} from '../lib/core-integrity.mjs';
async function fixture({replacement=false,duplicate=false,legacy=false,stale=false,crossType=false,validBson=false}={}){
 const secret='fixture-secret',u={_id:'user-doc',id:'u',role:'pro',email:'u@example.test',tokenVersion:2,status:'active'},p={_id:'p-doc',id:'p',userId:'u'};
 const hex='0123456789abcdef01234567';
 const oid={_bsontype:'ObjectId',toHexString:()=>hex,toString:()=>hex};
 if(crossType||validBson)u._id=oid;
 const id='pro:u:email',challenge=av.newChallenge(secret,id,u.email,Date.now()-1000);
 Object.assign(challenge.record,{state:'ready',...(!legacy?{accountDocumentId:replacement?'old-doc':crossType?hex:u._id,accountEmail:u.email,accountRole:u.role,accountTokenVersion:2}:{})});
 const writes=[];
 const D={collection:n=>({findOne:async q=>{if(n==='users')return q._id?.$ne?(duplicate?{_id:'duplicate'}:null):u;if(n==='pro_profiles')return q._id?.$ne?null:p;return challenge.record;},updateOne:async(q,v)=>{writes.push({n,q,v});return {matchedCount:n==='users'&&stale?0:1};}})};
 const ctx=vm.createContext({Date,Response,process:{env:{JWT_SECRET:secret}}});
 const deps={'@/lib/session-record-binding.mjs':{accountRecordBinding},'@/lib/api-helpers':{db:async()=>D,json:(b,status=200)=>Response.json(b,{status})},'@/lib/jwt':{getUserFromRequest:async()=>u},'@/lib/document-workflow.mjs':{uniqueIdentity},'@/lib/core-integrity.mjs':{uniqueProfile},'@/lib/account-verification.mjs':av,'@/lib/email':{sendEmail:async()=>{throw Error('provider must not run');}},'@/lib/sms':{sendSms:async()=>{throw Error('provider must not run');}}};
 const m=new vm.SourceTextModule(await readFile(new URL('../app/api/auth/verification/route.js',import.meta.url),'utf8'),{context:ctx});await m.link(s=>new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v);},{context:ctx}));await m.evaluate();
 return {writes,confirm:()=>m.namespace.POST({json:async()=>({channel:'email',action:'confirm',code:challenge.code})})};
}
test('verification denies replaced, unbound, duplicate and stale accounts',async()=>{for(const options of [{replacement:true},{legacy:true},{duplicate:true},{stale:true}]){const f=await fixture(options);const r=await f.confirm();assert.ok([401,409].includes(r.status));assert.equal(f.writes.filter(w=>w.n==='pro_profiles').length,0);if(!options.stale)assert.equal(f.writes.length,0);}});
test('verification updates only exact account and professional documents',async()=>{const f=await fixture();assert.equal((await f.confirm()).status,200);const user=f.writes.find(w=>w.n==='users'),profile=f.writes.find(w=>w.n==='pro_profiles');assert.equal(user.q._id,'user-doc');assert.equal(user.q.tokenVersion,2);assert.equal(profile.q._id,'p-doc');assert.equal(profile.q.userId,'u');});

test('verification rejects string/BSON document-ID collisions but accepts matching BSON identity',async()=>{
 const wrong=await fixture({crossType:true});
 assert.equal((await wrong.confirm()).status,409);
 assert.equal(wrong.writes.length,0);
 const right=await fixture({validBson:true});
 assert.equal((await right.confirm()).status,200);
 assert.equal(right.writes.find(w=>w.n==='users').q._id.toHexString(),'0123456789abcdef01234567');
});
