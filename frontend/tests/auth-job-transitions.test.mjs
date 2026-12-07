import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';
import * as sessionBinding from '../lib/session-record-binding.mjs';
import * as core from '../lib/core-integrity.mjs';
import {uniqueIdentity} from '../lib/document-workflow.mjs';
import * as schedule from '../lib/schedule-security.mjs';
import * as lifecycle from '../lib/lifecycle-email.mjs';
async function load(path,deps){const context=vm.createContext({Date,Response,console});const m=new vm.SourceTextModule(await readFile(new URL('../'+path,import.meta.url),'utf8'),{context});await m.link(s=>{assert.ok(deps[s],s);return new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v);},{context});});await m.evaluate();return m.namespace;}
const response=(b,s=200)=>Response.json(b,{status:s});
const req=body=>({json:async()=>body,headers:{get:()=>null}});
test('login and refresh deny inactive accounts without issuing credentials',async()=>{
 for(const status of ['suspended','banned','disabled','active',undefined]){
  const user={_id:'account-doc',id:'u',email:'user@example.test',role:'client',status,password:'hash',tokenVersion:0};let issued=0;
  const D={collection:n=>({findOne:async q=>n==='users'&&!q._id?.$ne?user:null})};
  const deps={'@/lib/session-record-binding.mjs':sessionBinding,'@/lib/document-workflow.mjs':{uniqueIdentity},'@/lib/api-helpers':{db:async()=>D,stripPwd:x=>x},'@/lib/account-verification.mjs':{professionalVerification:x=>x},bcryptjs:{default:{compareSync:()=>true}},'@/lib/jwt':{verifyToken:()=>({type:'refresh',sub:'u',tv:0}),signAccessToken:()=>{issued++;return 'access';},signRefreshToken:()=> 'refresh',buildAuthCookies:()=>[]},'next/server':{NextResponse:{json:(b,o)=>Response.json(b,o)}},'@/lib/auth-security':{clientIp:()=>'',attemptIdentifier:()=>'',checkLockout:async()=>({locked:false}),recordFailedAttempt:async()=>({locked:false,failedCount:1}),clearFailedAttempts:async()=>{},ensureAuthIndexes:async()=>{},MAX_FAILED_ATTEMPTS:5},'@/lib/email':{sendEmail:async()=>{}}};
  const login=await load('app/api/auth/login/route.js',deps),refresh=await load('app/api/auth/refresh/route.js',deps);
  const allowed=status===undefined||status==='active';
  const response=await login.POST(req({email:'user@example.test',password:'fixture'}));
  assert.equal(response.status,allowed?200:401);
  if(allowed)assert.equal((await response.json()).policyAcceptanceRequired,false);
  assert.equal((await refresh.POST(req({refreshToken:'fixture'}))).status,allowed?200:401);
  assert.equal(issued,allowed?2:0);
 }
});
async function jobFixture(job,actor={id:'c1',role:'client'},conflict=false){
 const writes=[],rows={jobs:[{_id:'job-doc',...job}],pro_profiles:[{_id:'profile-doc',id:'p1',userId:'u1'}],users:[{_id:'client-doc',id:'c1',role:'client'},{_id:'pro-user-doc',id:'u1',role:'pro'}]};
 const match=(row,q)=>Object.entries(q).every(([k,v])=>k==='$or'?v.some(x=>match(row,x)):v==null?row[k]==null:v&&typeof v==='object'&&'$ne' in v?row[k]!==v.$ne:row[k]===v);
 const D={collection:n=>({findOne:async q=>(rows[n]||[]).find(row=>match(row,q))||null,updateOne:async(q,u)=>{writes.push({q,u});return {matchedCount:conflict?0:1};},insertOne:async()=>{}})};
 const m=await load('app/api/jobs/[id]/route.js',{'@/lib/jwt':{getUserFromRequest:async()=>actor},'@/lib/core-integrity.mjs':core,'@/lib/schedule-security.mjs':schedule,'@/lib/lifecycle-email.mjs':lifecycle,'@/lib/api-helpers':{db:async()=>D,json:response,stripPwd:x=>x},uuid:{v4:()=> 'fixture'}});
 return {writes,patch:body=>m.PATCH(req(body),{params:Promise.resolve({id:job.id})}),cancel:()=>m.DELETE(req({}),{params:Promise.resolve({id:job.id})})};
}
test('job completion and reassignment reject illegal transitions and foreign owners',async()=>{
 const base={id:'j1',clientId:'c1',status:'assigned',assignedProId:'p1'};
 for(const [job,body] of [[{...base,status:'open',assignedProId:null},{status:'completed',proId:'p1'}],[base,{status:'completed',proId:'p2'}],[{...base,status:'completed'},{status:'open'}],[base,{status:'open'}]]){
 const f=await jobFixture(job);assert.equal((await f.patch(body)).status,409);assert.equal(f.writes.length,0);}
 const foreign=await jobFixture(base,{id:'c2'});assert.equal((await foreign.patch({status:'completed'})).status,403);assert.equal(foreign.writes.length,0);
 const f=await jobFixture(base);assert.equal((await f.patch({status:'completed'})).status,200);assert.equal(f.writes[0].q.status,'assigned');assert.equal(f.writes[0].q.clientId,'c1');assert.equal(f.writes[0].q._id,'job-doc');assert.deepEqual(f.writes[0].u.$set.lifecycleEmailIntent.names,['job-completed','review-request']);
 const stale=await jobFixture(base,undefined,true);assert.equal((await stale.patch({status:'completed'})).status,409);assert.equal((await stale.cancel()).status,409);
});

test('malformed login body rejects before database access or token issuance',async()=>{
 let touched=0;
 const fail=()=>{touched++;throw Error('unexpected access');};
 const login=await load('app/api/auth/login/route.js',{'@/lib/session-record-binding.mjs':sessionBinding,'@/lib/document-workflow.mjs':{uniqueIdentity},'@/lib/api-helpers':{db:fail,stripPwd:fail},'@/lib/account-verification.mjs':{professionalVerification:fail},bcryptjs:{default:{compareSync:fail}},'@/lib/jwt':{signAccessToken:fail,signRefreshToken:fail,buildAuthCookies:fail},'next/server':{NextResponse:{json:(b,o)=>Response.json(b,o)}},'@/lib/auth-security':{clientIp:fail,attemptIdentifier:fail,checkLockout:fail,recordFailedAttempt:fail,clearFailedAttempts:fail,ensureAuthIndexes:fail,MAX_FAILED_ATTEMPTS:5}});
 for(const request of [
  {json:async()=>{throw Error('malformed JSON');}},
  new Request('https://example.invalid/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"email":'}),
  req(null),req([]),req('text'),req(7),req({email:7,password:'x'}),req({email:' ',password:'x'}),req({email:'user@example.test',password:{}}),
  ...[null,{},[],false,0,'','owner','PRO'].map(role=>req({email:'user@example.test',password:'x',role}))
 ]){
  const result=await login.POST(request);assert.equal(result.status,400);assert.equal(result.headers.get('set-cookie'),null);
 }
 assert.equal(touched,0);
});
test('password login rejects cross-type replacement account IDs before issuing tokens',async()=>{
 const hex='0123456789abcdef01234567',user={_id:hex,id:'u',email:'user@example.test',role:'client',password:'hash',status:'active'};
 const replacement={...user,_id:{_bsontype:'ObjectId',toHexString:()=>hex,toString:()=>hex}};
 let issued=0;
 const D={collection:()=>({findOne:async q=>q._id?.$ne?null:q.email?user:replacement})};
 const login=await load('app/api/auth/login/route.js',{'@/lib/session-record-binding.mjs':sessionBinding,'@/lib/document-workflow.mjs':{uniqueIdentity},'@/lib/api-helpers':{db:async()=>D,stripPwd:x=>x},'@/lib/account-verification.mjs':{professionalVerification:x=>x},bcryptjs:{default:{compareSync:()=>true}},'@/lib/jwt':{signAccessToken:()=>{issued++;return 'access';},signRefreshToken:()=> 'refresh',buildAuthCookies:()=>[]},'next/server':{NextResponse:{json:(b,o)=>Response.json(b,o)}},'@/lib/auth-security':{clientIp:()=>'',attemptIdentifier:()=>'',checkLockout:async()=>({locked:false}),recordFailedAttempt:async()=>({locked:false,failedCount:1}),clearFailedAttempts:async()=>{},ensureAuthIndexes:async()=>{},MAX_FAILED_ATTEMPTS:5}});
 assert.equal((await login.POST(req({email:user.email,password:'fixture'}))).status,401);
 assert.equal(issued,0);
});
