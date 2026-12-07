import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {runtimeBuildIdentity} from '../lib/runtime-build-identity.mjs';
import {readFile} from 'node:fs/promises';
async function fixture(role,options={}){
 let probes=0;
 const env={RESEND_API_KEY:'fixture-private-email-key',RESEND_FROM_EMAIL:'sender@example.test',TWILIO_ACCOUNT_SID:'fixture-private-sid',TWILIO_AUTH_TOKEN:'fixture-private-token',TWILIO_FROM_NUMBER:'+15005550006',MONGO_URL:'mongodb://fixture-private-db',JWT_SECRET:'fixture-private-jwt',PUNCHLISTINGS_BUILD_SHA:'abcdef123',TWILIO_MODE:'mock'};
 const D={command:async()=>{probes++;if(options.databaseFailure)throw Error('fixture-private-db');return {ok:1};}};
 const context=vm.createContext({process:{env,uptime:()=>42},Date,Response,setTimeout,clearTimeout,AbortSignal,fetch:async(url)=>{probes++;assert.equal(url,'http://127.0.0.1:8001/openapi.json');if(options.backendFailure)throw Error('fixture-private-backend');return Response.json({openapi:'3.1.0'});}});
 const deps={'@/lib/runtime-build-identity.mjs':{runtimeBuildIdentity:()=>runtimeBuildIdentity({...env,NODE_ENV:'production'},{cwd:'/fixture',read:async()=> 'compiled-build-123\n'})},'@/lib/mongodb':{getDb:async()=>D},'@/lib/rbac':{requireAdmin:async()=>role==='admin'?{role}:null},'@/lib/legal-policies.mjs':{currentPolicies:async()=>[{slug:'terms',version:'version',updatedAt:null,content:'fixture-private-policy'}]}};
 const m=new vm.SourceTextModule(await readFile(new URL('../app/api/admin/system-status/route.js',import.meta.url),'utf8'),{context});
 await m.link(s=>new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v)},{context}));await m.evaluate();
 const response=await m.namespace.GET({});return {response,body:await response.json(),probes};
}
test('status rejects every non-admin role before probes',async()=>{
 for(const role of [null,'client','pro','moderator','subAdmin']){
  const f=await fixture(role);assert.equal(f.response.status,403);assert.equal(f.probes,0);
 }
});
test('admin status exposes measured health and no credentials or raw policy content',async()=>{
 const f=await fixture('admin');assert.equal(f.response.status,200);assert.equal(f.response.headers.get('cache-control'),'no-store');
 assert.equal(f.body.database,'available');assert.equal(f.body.backend,'available');assert.equal(f.body.buildSha,'abcdef123');assert.equal(f.body.artifactBuildId,'compiled-build-123');assert.match(f.body.buildSourceBinding,/not independently verified/);
 assert.equal(f.body.sms.mode,'mock');assert.equal(f.body.email.delivery,'unverified');assert.equal(f.body.uptimeSeconds,42);
 assert.doesNotMatch(JSON.stringify(f.body),/fixture-private|sender@example|15005550006/);
});
test('dependency failures are reported without leaking exceptions',async()=>{
 const f=await fixture('admin',{databaseFailure:true,backendFailure:true});
 assert.equal(f.body.database,'unavailable');assert.equal(f.body.backend,'unavailable');assert.doesNotMatch(JSON.stringify(f.body),/fixture-private/);
});

test('build diagnostic separates source declaration from artifact and rejects missing or unsafe identifiers',async()=>{
 const env={NODE_ENV:'production',PUNCHLISTINGS_BUILD_SHA:'a'.repeat(40)};
 const good=await runtimeBuildIdentity(env,{cwd:'/fixture',read:async(p)=>{assert.match(p,/\.next\/BUILD_ID$/);return 'artifact_123\n';}});
 assert.equal(good.declaredSha,'a'.repeat(40));assert.equal(good.artifactId,'artifact_123');
 for(const read of [async()=>{throw Error('private path');},async()=>'/private/path',async()=> 'x'.repeat(129)])assert.equal((await runtimeBuildIdentity(env,{cwd:'/fixture',read})).artifactId,null);
 assert.equal((await runtimeBuildIdentity({...env,NODE_ENV:'development'},{read:async()=>assert.fail('development must not read')})).artifactId,null);
 assert.equal((await runtimeBuildIdentity({PUNCHLISTINGS_BUILD_SHA:'private token'})).declaredSha,null);
});
