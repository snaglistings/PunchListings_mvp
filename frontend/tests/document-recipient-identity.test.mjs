import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedHomeownerEmail,resolveRecipient} from '../lib/document-workflow.mjs';
const hex='0123456789abcdef01234567';
const account={_id:hex,id:'client',email:'client@example.invalid',role:'client',verifiedEmail:true,status:'active'};
function fixture(a=account,b=account,duplicate=false){
 return {collection:n=>{assert.equal(n,'users');return {findOne:async q=>q._id?.$ne?(duplicate?{_id:'duplicate'}:null):q.email?a:b};}};
}
test('document recipient email and logical identity must bind the same exact account',async()=>{
 const D=fixture();assert.deepEqual(await verifiedHomeownerEmail(D,' CLIENT@example.invalid '),account);
 for(const replacement of [{...account,_id:'new-record'},{...account,_id:{_bsontype:'ObjectId',toHexString:()=>hex,equals:()=>true}},{...account,status:'suspended'},{...account,verifiedEmail:false},{...account,email:'other@example.invalid'}]){
  const F=fixture(account,replacement);
  assert.equal(await verifiedHomeownerEmail(F,account.email),null);
  await assert.rejects(resolveRecipient(F,{id:'pro'},{recipientEmail:account.email}),/unambiguous/);
 }
 assert.equal(await verifiedHomeownerEmail(fixture({...account,status:'disabled'}),account.email),null);
 assert.equal(await verifiedHomeownerEmail(fixture(account,account,true),account.email),null);
});
