import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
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
 const auth=await load('lib/jwt.js',{jsonwebtoken:{default:{verify:()=>payload}}});
 const req={headers:{get:key=>key==='authorization'?'Bearer fixture':null}};
 for(const role of ['client','pro','admin','subAdmin','moderator']){
  const user={id:'u',role,tokenVersion:2,status:'active',acceptedTos:{version:'old'}};
  const db={collection:name=>{assert.equal(name,'users');return {findOne:async()=>user};}};
  assert.equal(await auth.getUserFromRequest(req,db),user);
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
});
test('root layout no longer mounts a global policy gate; signup keeps individual checkboxes',async()=>{
 const layout=await readFile(new URL('../app/layout.js',import.meta.url),'utf8'),gate=await readFile(new URL('../components/PolicyGate.js',import.meta.url),'utf8'),auth=await readFile(new URL('../components/AuthForm.js',import.meta.url),'utf8');
 assert.doesNotMatch(layout,/<PolicyGate|import PolicyGate/);
 assert.doesNotMatch(gate,/setInterval|api\/legal\?status=1|Accept and continue/);
 assert.match(auth,/mode==='signup'&&<div/);assert.match(auth,/<PolicyChecks/);
 assert.match(auth,/mode==='signup'&&!allAccepted/);
});
