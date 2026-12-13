import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import {uniqueIdentity} from '../lib/document-workflow.mjs';
import * as sessionBinding from '../lib/session-record-binding.mjs';
import {normalizePhone} from '../lib/account-verification.mjs';
async function load(path,deps,extra={}){
 const context=vm.createContext({URL,Response,Date,Buffer,process:{env:{JWT_SECRET:'fixture-only-secret'}},...extra});
 const m=new vm.SourceTextModule(await readFile(new URL('../'+path,import.meta.url),'utf8'),{context});
 await m.link(s=>{assert.ok(deps[s],s);return new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v);},{context});});await m.evaluate();return m.namespace;
}
const req=(url='',body={})=>({url:'https://example.test/api?'+url,json:async()=>body,headers:{get:()=>null}});
const json=(b,s=200)=>Response.json(b,{status:s});
async function fixture(path,{role='admin',rows=[],target={id:'target',role:'client',name:'Test'},audit=true}={}){
 let reads=0,filter,projection,limit,signs=0;
 const D={collection:()=>({findOne:async()=>{reads++;return target;},find:(q,o)=>{reads++;filter=q;projection=o?.projection;return {sort:()=>({limit:n=>{limit=n;return {toArray:async()=>rows};},toArray:async()=>rows})};}})};
 const actor={id:'staff',role};
  const deps={'@/lib/api-helpers':{db:async()=>D,json,stripPwd:x=>x},'@/lib/jwt':{getUserFromRequest:async()=>actor,signPreviewToken:()=>{signs++;return 'preview';}},'@/lib/rbac':{requireAdmin:async()=>role==='admin'?actor:null,requireAdminOrSubAdmin:async()=>['admin','subAdmin'].includes(role)?actor:null},'@/lib/audit':{logAudit:async()=>audit?{}:null,ipFromReq:()=>''},'@/lib/legal-policies.mjs':{currentPolicies:async()=>[],acceptanceStatus:()=>[]},'@/lib/account-verification.mjs':{normalizePhone}};
 const m=await load(path,deps);return {m,reads:()=>reads,filter:()=>filter,projection:()=>projection,limit:()=>limit,signs:()=>signs};
}
test('preview issuance restricts targets, requires audit and redacts user',async()=>{
 const p='app/api/admin/impersonate/route.js';
 for(const role of ['subAdmin','client']){const f=await fixture(p,{role});assert.equal((await f.m.POST(req('',{targetUserId:'target'}))).status,403);assert.equal(f.reads(),0);}
 for(const target of [{id:'target',role:'admin'},{id:'target',role:'pro',status:'suspended'}]){const f=await fixture(p,{target});assert.equal((await f.m.POST(req('',{targetUserId:'target'}))).status,403);assert.equal(f.signs(),0);}
 const noAudit=await fixture(p,{audit:false});assert.equal((await noAudit.m.POST(req('',{targetUserId:'target'}))).status,503);assert.equal(noAudit.signs(),0);
 const f=await fixture(p,{target:{id:'target',role:'client',name:'Test',password:'private'}});
 assert.equal((await f.m.POST(req('',{targetUserId:{$ne:null}}))).status,400);
 const res=await f.m.POST(req('',{targetUserId:'target'}));assert.equal(res.status,200);const b=await res.json();assert.equal(b.expiresIn,300);assert.equal(b.tokenType,'preview');assert.equal(Object.hasOwn(b.user,'password'),false);
});
test('signed preview token expires after five minutes and cannot authenticate or refresh',async()=>{
  const auth=await load('lib/jwt.js',{'./legal-policies.mjs':{currentPolicies:async()=>[],hasCurrentAcceptance:()=>true},'./session-record-binding.mjs':sessionBinding,jsonwebtoken:{default:jwt}});
 const token=auth.signPreviewToken({id:'target',role:'client'},{id:'staff'});
 const payload=auth.verifyToken(token);assert.equal(payload.type,'preview');assert.equal(payload.actorId,'staff');assert.equal(payload.exp-payload.iat,300);
 const request={headers:{get:k=>k.toLowerCase()==='authorization'?'Bearer '+token:null},json:async()=>({refreshToken:token})};
 const db={collection:()=>{throw Error('preview must not query account');}};
 assert.equal(await auth.getSessionUser(request,db),null);assert.equal(await auth.getUserFromRequest(request,db),null);
  const refresh=await load('app/api/auth/refresh/route.js',{'@/lib/api-helpers':{db:async()=>{throw Error('preview must not acquire database');}},'@/lib/document-workflow.mjs':{uniqueIdentity},'@/lib/session-record-binding.mjs':sessionBinding,'@/lib/jwt':{verifyToken:auth.verifyToken,signAccessToken:auth.signAccessToken,signRefreshToken:auth.signRefreshToken,buildAuthCookies:auth.buildAuthCookies},'next/server':{NextResponse:{json:(b,o)=>Response.json(b,o)}}});
 assert.equal((await refresh.POST(request)).status,401);
});
test('CSV neutralizes formula prefixes and JSON excludes private fields',async()=>{
 const f=await fixture('app/api/admin/users/export/route.js',{rows:[{id:'a',name:' =1+1',email:'@example.test',phone:'+1234',password:'private'},{id:'b',name:'normal, "name"',phone:'\r=1'}]});
 const res=await f.m.GET(req('format=csv'));assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');const csv=await res.text();
 for(const s of ["' =1+1","'@example.test","'+1234","normal, \"\"name\"\""])assert.ok(csv.includes(s),s);
 const data=await (await f.m.GET(req('format=json'))).json();assert.equal(Object.hasOwn(data[0],'password'),false);assert.equal(f.projection().password,undefined);
 assert.equal((await f.m.GET(req('format=xml'))).status,400);
});
test('audit metadata excludes raw historical snapshots and validates filters',async()=>{
 const f=await fixture('app/api/admin/audit-log/route.js',{rows:[{id:'a',actorId:'staff',actorRole:'admin',action:'user.edit',target:{type:'user',id:'target',email:'private@example.test'},before:{password:'private'},after:{token:'private'},ip:'private',ua:'private',at:'2026-12-04T00:00:00Z'}]});
 const res=await f.m.GET(req('limit=bad'));assert.equal(res.status,200);assert.equal(f.limit(),100);assert.doesNotMatch(await res.text(),/private|before|after|password/);
 assert.equal((await f.m.GET(req('action=%24bad'))).status,400);
 const g=await fixture('app/api/admin/audit-log/route.js',{role:'subAdmin'});assert.equal((await g.m.GET(req())).status,403);assert.equal(g.reads(),0);
});
test('user search escapes literal regex characters and validates input',async()=>{
 const f=await fixture('app/api/admin/users/route.js',{rows:[{id:'a',name:'Test',password:'private',tokenVersion:4}]});
 const res=await f.m.GET(req('search='+encodeURIComponent('.*(a)+')+'&limit=bad'));assert.equal(res.status,200);assert.equal(f.limit(),500);
 const pattern=f.filter().$or[0].name.$regex;assert.equal(new RegExp(pattern).test('.*(a)+'),true);assert.equal(new RegExp(pattern).test('aaaa'),false);
 assert.doesNotMatch(await res.text(),/password|tokenVersion|private/);
 assert.equal((await f.m.GET(req('role=unknown'))).status,400);assert.equal((await f.m.GET(req('search='+'a'.repeat(101)))).status,400);
});
