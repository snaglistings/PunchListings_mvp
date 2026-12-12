import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as sessionBinding from '../lib/session-record-binding.mjs';
async function load(path,deps,globals={}){
 const context=vm.createContext({Response,process:{env:{JWT_SECRET:'isolated-test-secret'}},...globals});
 const mod=new vm.SourceTextModule(await readFile(new URL('../'+path,import.meta.url),'utf8'),{context});
 await mod.link(name=>{
  assert.ok(deps[name],name);
  return new vm.SyntheticModule(Object.keys(deps[name]),function(){for(const [k,v] of Object.entries(deps[name]))this.setExport(k,v);},{context});
 });
 await mod.evaluate();return mod.namespace;
}
test('session resolution ignores policy history but retains access-token, account and revocation checks',async()=>{
 let payload={type:'access',sub:'u',tv:2};
  const auth=await load('lib/jwt.js',{'./session-record-binding.mjs':sessionBinding,jsonwebtoken:{default:{verify:()=>payload}}});
 const req={headers:{get:key=>key==='authorization'?'Bearer fixture':null}};
 for(const role of ['client','pro','admin','subAdmin','moderator']){
  const user={_id:'doc-u',id:'u',role,tokenVersion:2,status:'active',acceptedTos:{version:'old'}};
  const db={collection:name=>{assert.equal(name,'users');return {findOne:async q=>q._id?.$ne?null:user};}};
  const result=await auth.getUserFromRequest(req,db);assert.equal(result.id,user.id);assert.equal(result.role,role);assert.equal(result._id,undefined);
  user.status='suspended';assert.equal(await auth.getUserFromRequest(req,db),null);
  user.status='active';user.tokenVersion=3;assert.equal(await auth.getUserFromRequest(req,db),null);
  user.tokenVersion=2;payload.type='preview';assert.equal(await auth.getUserFromRequest(req,db),null);
  payload.type='refresh';assert.equal(await auth.getUserFromRequest(req,db),null);
  payload.type='access';
 }
});
test('authentication-only status does not read policy content or mutate acceptance',async()=>{
 let token=null,user=null,offline=false,dbCalls=0;
 const D={collection:name=>{assert.equal(name,'users');return {findOne:async()=>user};}};
 const route=await load('app/api/auth/session/route.js',{'@/lib/api-helpers':{db:async()=>{dbCalls++;if(offline)throw Error('offline');return D;}},'@/lib/jwt':{extractToken:()=>token,getSessionUser:async(req,db)=>db.collection('users').findOne({})}});
 let res=await route.GET({});assert.equal(res.status,200);assert.deepEqual(await res.json(),{authenticated:false});assert.equal(dbCalls,0);
 token='fixture';res=await route.GET({});assert.deepEqual(await res.json(),{authenticated:false});
 user={id:'u',acceptedTos:{version:'old'}};res=await route.GET({});assert.deepEqual(await res.json(),{authenticated:true});
 assert.equal(res.headers.get('cache-control'),'no-store');assert.equal(user.acceptedTos.version,'old');
 offline=true;res=await route.GET({});assert.equal(res.status,503);
 assert.deepEqual(await res.json(),{
  code:'SESSION_STATUS_UNAVAILABLE',
  cause:'SESSION_LOOKUP_FAILED',
  error:'Session status temporarily unavailable. Please retry.',
 });
});
test('root layout no longer mounts a global policy gate; signup keeps individual checkboxes',async()=>{
 const layout=await readFile(new URL('../app/layout.js',import.meta.url),'utf8'),gate=await readFile(new URL('../components/PolicyGate.js',import.meta.url),'utf8'),auth=await readFile(new URL('../components/AuthForm.js',import.meta.url),'utf8');
 assert.doesNotMatch(layout,/<PolicyGate|import PolicyGate/);
 assert.doesNotMatch(gate,/setInterval|api\/legal\?status=1|Accept and continue/);
 assert.match(auth,/mode==='signup'&&<div/);assert.match(auth,/<PolicyChecks/);
 assert.match(auth,/mode==='signup'&&!allAccepted/);
});

test('access sessions deny duplicate identities, stale role, email, malformed subject and revision',async()=>{
 let payload={type:'access',sub:'u',tv:2,role:'pro',email:'a@example.test'},row={_id:'doc',id:'u',role:'pro',email:'a@example.test',tokenVersion:2,password:'secret'},duplicate=false,reads=0;
  const auth=await load('lib/jwt.js',{'./session-record-binding.mjs':sessionBinding,jsonwebtoken:{default:{verify:()=>payload}}});const req={headers:{get:k=>k==='authorization'?'Bearer fixture':null}};
 const D={collection:()=>({findOne:async q=>{reads++;return q._id?.$ne?(duplicate?{_id:'other'}:null):row;}})};
 assert.equal((await auth.getSessionUser(req,D)).password,undefined);
 duplicate=true;assert.equal(await auth.getSessionUser(req,D),null);duplicate=false;
 for(const change of [{role:'admin'},{email:'b@example.test'},{tv:'2'},{sub:{$ne:null}}]){const old=payload;payload={...old,...change};assert.equal(await auth.getSessionUser(req,D),null);payload=old;}
 const before=reads;payload.type='preview';assert.equal(await auth.getSessionUser(req,D),null);assert.equal(reads,before);
});
