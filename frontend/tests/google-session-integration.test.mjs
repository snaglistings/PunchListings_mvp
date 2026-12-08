// Requires installed repository dependencies (jsonwebtoken); no external DB or provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {validSessionRecord,validSessionVersion} from '../lib/session-record-binding.mjs';
process.env.JWT_SECRET=randomBytes(32).toString('hex');
process.env.NODE_ENV='production';
const jwt=await import('../lib/jwt.js');
const original={_id:'record-a',id:'account-a',role:'client',email:'fixture@example.invalid',status:'active',tokenVersion:4};
function fixture(){
  let user={...original};
  const D={collection:name=>{assert.equal(name,'users');return {findOne:async q=>q.id===user?.id&&!(q._id?.$ne===user._id)?{...user}:null};}};
  return {D,get:()=>user,replace:u=>{user=u;}};
}
async function refreshRoute(F){
  const context=vm.createContext({Response});
  const modules={'@/lib/api-helpers':{db:async()=>F.D},'@/lib/session-record-binding.mjs':{validSessionRecord,validSessionVersion},
    '@/lib/document-workflow.mjs':{uniqueIdentity:async(_D,name,field,id)=>name==='users'&&field==='id'&&F.get()?.id===id?F.get():null},
    '@/lib/jwt':{verifyToken:jwt.verifyToken,signAccessToken:jwt.signAccessToken,buildAuthCookies:jwt.buildAuthCookies},
    'next/server':{NextResponse:{json:(body,opts)=>Response.json(body,opts)}}};
  const source=await readFile(new URL('../app/api/auth/refresh/route.js',import.meta.url),'utf8');
  const mod=new vm.SourceTextModule(source,{context});
  await mod.link(spec=>{const e=modules[spec];assert.ok(e,spec);return new vm.SyntheticModule(Object.keys(e),function(){for(const [k,v] of Object.entries(e))this.setExport(k,v);},{context});});
  await mod.evaluate();
  return mod.namespace.POST;
}
const request=(cookie)=>new Request('https://example.invalid/api/auth/refresh',{method:'POST',headers:{cookie}});
test('actual signed OAuth access and refresh tokens carry exact document and version',async()=>{
  const F=fixture(),u=F.get(),access=jwt.signAccessToken(u,{bindRecord:true}),refresh=jwt.signRefreshToken(u,{bindRecord:true});
  const cookies=jwt.buildAuthCookies(access,refresh);
  for(const cookie of cookies)for(const flag of ['HttpOnly','Secure','SameSite=Lax','Path=/'])assert.ok(cookie.includes(flag));
  assert.equal(jwt.verifyToken(access).record,'string:record-a');assert.equal(jwt.verifyToken(refresh).record,'string:record-a');assert.equal(jwt.verifyToken(refresh).role,u.role);assert.equal(jwt.verifyToken(refresh).email,u.email);
  const accessReq=request(cookies[0].split(';')[0]);
  assert.equal((await jwt.getSessionUser(accessReq,F.D)).id,u.id);
  assert.equal(await jwt.getSessionUser(request(cookies[1].split(';')[0]),F.D),null);
  F.replace({...u,_id:'record-b'});
  assert.equal(await jwt.getSessionUser(accessReq,F.D),null);
  F.replace({...u,tokenVersion:5});
  assert.equal(await jwt.getSessionUser(accessReq,F.D),null);
});
test('actual refresh endpoint preserves record binding and rejects replaced or revoked accounts',async()=>{
  const F=fixture(),u=F.get(),refresh=jwt.signRefreshToken(u,{bindRecord:true});
  const call=await refreshRoute(F),req=()=>request('pl_refresh_token='+refresh);
  const r=await call(req());assert.equal(r.status,200);
  assert.equal(r.headers.get('cache-control'),'private, no-store');
  assert.equal(jwt.verifyToken((await r.json()).token).record,'string:record-a');
  for(const changed of [{...u,_id:'replacement'},{...u,tokenVersion:5},{...u,status:'suspended'},{...u,role:'admin'},{...u,role:'pro'},{...u,email:'changed@example.invalid'}]){
    F.replace(changed);assert.equal((await call(req())).status,401);
  }
  F.replace(u);
  assert.equal((await call(request('pl_refresh_token='+jwt.signAccessToken(u,{bindRecord:true})))).status,401);
  const legacy=jwt.signRefreshToken(u);assert.equal((await call(request('pl_refresh_token='+legacy))).status,200);
});
