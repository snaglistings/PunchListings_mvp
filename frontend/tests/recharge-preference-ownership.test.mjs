import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import {ownedProfile,exactProfileFilter} from '../lib/core-integrity.mjs';

test('recharge preferences read and update only the authenticated profile', async () => {
 const context = vm.createContext({ URL });
 const profile = { _id:'doc', id:'shared', userId:'owner', autoRecharge:{ threshold:7 } };
 let matchedCount = 1,duplicate=false;
 let writes = 0;
 const D = { collection() { return {
  async findOne(query) {
   if(query._id?.$ne){assert.equal(query._id.$ne,'doc');return duplicate?{_id:'other'}:null;}
   assert.deepEqual({...query}, {userId:'owner',$or:[{id:'shared'},{userId:'shared'}]});
   return profile;
  },
  async updateOne(query) {
   writes++;
   assert.deepEqual({...query}, { _id:'doc', id:'shared', userId:'owner' });
   return {matchedCount};
  }
 }; }};
 const bindings = {
  '@/lib/jwt':{getUserFromRequest:async () => ({role:'pro',id:'owner'})},
  '@/lib/core-integrity.mjs':{ownedProfile,exactProfileFilter},
  '@/lib/api-helpers':{db:async () => D,json:(body,status=200) => ({body,status})}
 };
 const route = new vm.SourceTextModule(await readFile(new URL('../app/api/credits/auto-recharge/route.js',import.meta.url),'utf8'),{context});
 await route.link(name => new vm.SyntheticModule(Object.keys(bindings[name]),function(){
  for(const [key,value] of Object.entries(bindings[name])) this.setExport(key,value);
 },{context}));
 await route.evaluate();
 const req = {url:'https://example.test/?proId=shared',json:async () => ({proId:'shared',enabled:false})};
 assert.equal((await route.namespace.GET(req)).body.threshold,7);
 assert.equal((await route.namespace.POST(req)).status,200);
 matchedCount = 0;
 assert.equal((await route.namespace.POST(req)).status,404);
 req.json = async () => ({proId:'shared',enabled:true});
 assert.equal((await route.namespace.POST(req)).status,503);
 duplicate=true;assert.equal((await route.namespace.GET(req)).status,404);assert.equal((await route.namespace.POST(req)).status,404);
 assert.equal(writes,2);
});
