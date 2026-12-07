import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {resolveLinkedGoogleAccount,googleIdentityKey} from '../lib/google-linked-account.mjs';
import {GOOGLE_ISSUER} from '../lib/google-oidc.mjs';
const identity={issuer:GOOGLE_ISSUER,subject:'fixture-google-subject',email:'old+tag@example.invalid',emailVerified:true};
const old={id:'old-id',_id:'old-doc',email:identity.email,role:'client',status:'active',tokenVersion:0};
const link={_id:googleIdentityKey(identity),issuer:identity.issuer,subject:identity.subject,userId:old.id,userRecordId:old._id,accountTokenVersion:0,status:'linked',revokedAt:null};
const row={name:'Fixture',email:'new@example.invalid',role:'pro',password:'fixture-password',businessName:'Fixture Business'};
async function fixture({actor={role:'admin',id:'admin-fixture'},users=[]}={}){
 const rows={users:structuredClone(users),client_profiles:[],pro_profiles:[],google_auth_identities:[link]};
 let count=0,audits=0;
 const D={collection(name){assert.ok(Object.hasOwn(rows,name),name);return {
   findOne:async q=>rows[name].find(r=>q.email?.$regex?new RegExp(q.email.$regex,q.email.$options).test(r.email):Object.entries(q).every(([k,v])=>r[k]===v))??null,
   find:q=>({limit:n=>({toArray:async()=>rows[name].filter(r=>Object.entries(q).every(([k,v])=>r[k]===v)).slice(0,n)})}),
   insertOne:async r=>{rows[name].push({_id:'doc-'+(++count),...r});}
 };}};
 const context=vm.createContext({Buffer});
 const bindings={'@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>({body,status}),stripPwd:()=>assert.fail('unexpected projection')},'@/lib/jwt':{getUserFromRequest:async()=>actor},'@/lib/audit':{logAudit:async()=>{audits++;},ipFromReq:()=>''},bcryptjs:{default:{hash:async()=> 'fixture-hash'}},uuid:{v4:()=> 'generated-'+(++count)}};
 const mod=new vm.SourceTextModule(await readFile(new URL('../app/api/admin/users/import/route.js',import.meta.url),'utf8'),{context});
 await mod.link(spec=>{const e=bindings[spec];assert.ok(e,spec);return new vm.SyntheticModule(Object.keys(e),function(){for(const [k,v] of Object.entries(e))this.setExport(k,v);},{context});});await mod.evaluate();
 const post=body=>mod.namespace.POST({json:async()=>body,headers:new Headers()});
 return {D,rows,post,audits:()=>audits};
}
const payload=(rows,dryRun=false)=>({format:'json',content:JSON.stringify(rows),dryRun});
test('native import rejects non-admin and privileged roles, ignores untrusted provider and verification metadata',async()=>{
 const F=await fixture({actor:{role:'subAdmin',id:'other'}});assert.equal((await F.post(payload([row]))).status,403);assert.equal(F.rows.users.length,0);
 const G=await fixture();const r=await G.post(payload([{...row,googleIdentity:identity},{...row,email:'b@example.invalid',verifiedEmail:true},{...row,email:'c@example.invalid',role:'admin'}]));assert.equal(r.body.errors,1);assert.equal(r.body.imported,2);assert.equal(G.rows.users.length,2);assert.equal(G.rows.google_auth_identities.length,1);for(const u of G.rows.users){assert.equal(Object.hasOwn(u,'googleIdentity'),false);assert.equal(Object.hasOwn(u,'verifiedEmail'),false);assert.equal(u.role,'pro');}
});
test('native import skips case-variant collision and creates only explicit local account/profile fields',async()=>{
 const F=await fixture({users:[{...old,email:identity.email.toUpperCase()}]});
 const r=await F.post(payload([{...row,email:identity.email},{...row,email:'NEW@example.invalid'},row]));assert.equal(r.body.imported,1);assert.equal(r.body.skipped,2);assert.equal(F.rows.users.length,2);assert.equal(F.rows.pro_profiles.length,1);assert.equal(F.rows.pro_profiles[0].businessName,row.businessName);assert.equal(F.rows.google_auth_identities.length,1);assert.equal(F.audits(),1);assert.equal(F.rows.users[1].verifiedEmail,undefined);
});
test('native CSV import denies ambiguous headers, extra columns, unterminated quotes and conflicting aliases',async()=>{
 const F=await fixture();
 for(const content of ['name,email,email,role,password\nFixture,a@example.invalid,b@example.invalid,client,fixture-password','name,email,role,password,__proto__\nFixture,a@example.invalid,client,fixture-password,x','name,email,role,password\nFixture,a@example.invalid,client,fixture-password,extra','name,email,role,password\nFixture,a@example.invalid,client,"fixture-password'])assert.equal((await F.post({format:'csv',content})).status,400);
 const r=await F.post(payload([{...row,businessname:'Other'}]));assert.equal(r.body.errors,1);assert.equal(F.rows.users.length,0);
 const ok=await F.post({format:'csv',content:'name,email,role,password,businessName\nFixture,a@example.invalid,pro,fixture-password,"Fixture, Business"'});assert.equal(ok.body.imported,1);assert.equal(F.rows.pro_profiles[0].businessName,'Fixture, Business');
});
test('orphan Google identity cannot authenticate a newly imported same-email user or replacement logical account',async()=>{
 const F=await fixture();await assert.rejects(resolveLinkedGoogleAccount(F.D,identity,'client'));
 const r=await F.post(payload([{...row,email:identity.email,role:'client'}]));assert.equal(r.body.imported,1);await assert.rejects(resolveLinkedGoogleAccount(F.D,identity,'client'));
 F.rows.users[0].id=old.id;F.rows.client_profiles[0].userId=old.id;await assert.rejects(resolveLinkedGoogleAccount(F.D,identity,'client'));assert.equal(F.rows.google_auth_identities[0].userRecordId,old._id);
});
