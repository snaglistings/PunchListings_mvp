import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {passwordResetOrigin} from '../lib/password-reset-origin.mjs';
import {uniqueIdentity} from '../lib/document-workflow.mjs';

async function load(path,deps,env={}){
 const context=vm.createContext({process:{env},Date,Buffer,console:{log(){},warn(){},error(){}}});
 const m=new vm.SourceTextModule(await readFile(new URL('../'+path,import.meta.url),'utf8'),{context});
 await m.link(spec=>{
  const values=deps[spec];assert.ok(values,'Unexpected import '+spec);
  return new vm.SyntheticModule(Object.keys(values),function(){for(const [k,v] of Object.entries(values))this.setExport(k,v)},{context});
 });
 await m.evaluate();return m.namespace;
}
const token='a'.repeat(64);
const req=body=>({json:async()=>body,headers:{get:()=>null}});
const reply={json:(body,opts={})=>({body,status:opts.status||200})};
async function fixture(delivery={status:'sent',msgId:'fixture-id',mock:false}){
 const user={_id:'account-doc',id:'fixture-user',role:'client',email:'test@example.test',password:'old',tokenVersion:0};
 let record=null, sends=0, changes=0;
 const tokens={
  insertOne:async value=>{record={...value};},
  findOne:async()=>record&&({...record}),
  updateOne:async(filter,patch)=>{
   if(!record||record.used||filter.tokenHash!==record.tokenHash||(filter.expiresAt&&record.expiresAt<=filter.expiresAt.$gt))return {matchedCount:0};
   Object.assign(record,patch.$set);return {matchedCount:1};
  },
  updateMany:async()=>({matchedCount:0})
 };
 const users={
  findOne:async filter=>filter._id?.$ne?null:(filter.id===user.id||filter.email===user.email)?{...user}:null,
  updateOne:async(filter,patch)=>{
   if(filter.$or){
    if(user.resetRequestedAt&&Date.now()-user.resetRequestedAt.getTime()<60000)return {matchedCount:0};
   }else if(filter.tokenVersion!==user.tokenVersion||filter.password!==user.password)return {matchedCount:0};
   Object.assign(user,patch.$set);if(patch.$inc){user.tokenVersion+=patch.$inc.tokenVersion;changes++;}
   return {matchedCount:1};
  }
 };
 const deps={
  '@/lib/api-helpers':{db:async()=>({collection:n=>n==='users'?users:tokens})},
  'next/server':{NextResponse:reply},
  '@/lib/email':{sendEmail:async()=>{sends++;return delivery;}},
  '@/lib/auth-security':{generateResetToken:()=>token,hashToken:t=>'hash:'+t,ensureAuthIndexes:async()=>{},RESET_TOKEN_TTL_MS:3600000,clearFailedAttempts:async()=>{},attemptIdentifier:()=>'',clientIp:()=>''}
 };
 const forgot=await load('app/api/auth/forgot-password/route.js',{...deps,'@/lib/password-reset-origin.mjs':{passwordResetOrigin},'@/lib/document-workflow.mjs':{uniqueIdentity}},{APP_ORIGIN:'https://example.test',NODE_ENV:'production'});
 const reset=await load('app/api/auth/reset-password/route.js',{...deps,'@/lib/document-workflow.mjs':{uniqueIdentity},bcryptjs:{default:{hash:async p=>'hashed:'+p}}});
 return {forgot:forgot.POST,reset:reset.POST,record:()=>record,user,sends:()=>sends,changes:()=>changes};
}
test('concurrent recovery requests issue only one email',async()=>{
 const f=await fixture();
 const results=await Promise.all(Array.from({length:5},()=>f.forgot(req({email:f.user.email}))));
 assert.ok(results.every(r=>r.status===200&&r.body.ok));
 assert.equal(f.sends(),1);
 assert.equal(f.record().used,false);
});
test('mock, failed and missing message ID invalidate reset tokens',async()=>{
 for(const result of [{mock:true,status:'simulated'},{mock:false,status:'error'},{mock:false,status:'sent'}]){
  const f=await fixture(result);
  assert.equal((await f.forgot(req({email:f.user.email}))).status,200);
  assert.equal(f.record().used,true);
  assert.equal(f.record().invalidatedBy,'delivery_failed');
  assert.equal((await f.reset(req({token,newPassword:'valid-password'}))).status,400);
  assert.equal(f.changes(),0);
 }
});
test('simultaneous reuse of one reset token changes credentials only once',async()=>{
 const f=await fixture();await f.forgot(req({email:f.user.email}));
 const results=await Promise.all([f.reset(req({token,newPassword:'valid-password-one'})),f.reset(req({token,newPassword:'valid-password-two'}))]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
 assert.equal(f.changes(),1);assert.equal(f.user.tokenVersion,1);assert.equal(f.sends(),1);assert.equal(f.user.securityEmailPending,true);assert.equal(f.user.securityEmailIntent.destination,f.user.email);assert.equal(f.user.securityEmailIntent.revision,'1');
 assert.equal((await f.reset(req({token,newPassword:'another-password'}))).status,400);
});
test('unknown email and invalid inputs remain generic',async()=>{
 const f=await fixture();
 for(const email of ['other@example.test',{},'not-an-email'])assert.equal((await f.forgot(req({email}))).status,200);
 assert.equal(f.sends(),0);
 for(const body of [{token:{},newPassword:'valid-password'},{token,newPassword:{}},{token,newPassword:'x'.repeat(73)}])assert.equal((await f.reset(req(body))).status,400);
});

test('reset tokens cannot follow a replaced account, changed email or bumped version',async()=>{for(const change of [{_id:'replacement'},{email:'changed@example.test'},{tokenVersion:2}]){const f=await fixture();await f.forgot(req({email:f.user.email}));Object.assign(f.user,change);assert.equal((await f.reset(req({token,newPassword:'valid-password'}))).status,400);assert.equal(f.changes(),0);}});
