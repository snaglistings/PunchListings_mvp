import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import jwt from 'jsonwebtoken';
import * as sessionBinding from '../lib/session-record-binding.mjs';
test('existing access tokens cannot authenticate inactive accounts',async()=>{
 const context=vm.createContext({process:{env:{JWT_SECRET:'fixture-secret'}},Date});
 const m=new vm.SourceTextModule(await readFile(new URL('../lib/jwt.js',import.meta.url),'utf8'),{context});
  const deps={jsonwebtoken:{default:jwt},'./legal-policies.mjs':{currentPolicies:async()=>[],hasCurrentAcceptance:()=>true},'./session-record-binding.mjs':sessionBinding};
 await m.link(s=>new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v);},{context}));await m.evaluate();
 const user={_id:'doc-u',id:'u',role:'client',tokenVersion:0},token=m.namespace.signAccessToken(user);
 const req={headers:{get:k=>k==='authorization'?'Bearer '+token:null}};
 for(const status of ['suspended','disabled','banned','inactive','deleted']){
  const D={collection:()=>({findOne:async q=>q._id?.$ne?null:{...user,status}})};
  assert.equal(await m.namespace.getSessionUser(req,D),null);
  assert.equal(await m.namespace.getUserFromRequest(req,D),null);
 }
 for(const status of [undefined,'active']){
  const D={collection:()=>({findOne:async q=>q._id?.$ne?null:{...user,status}})};
  assert.equal((await m.namespace.getSessionUser(req,D)).id,'u');
 }
});
