import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

test('referral history denies ambiguous profiles and reuses a concurrently assigned code', async () => {
 const context=vm.createContext({URL});
 const profile={_id:'doc',id:'pro',userId:'owner'};
 let duplicate=true, writes=0;
 const empty={project(){return this},sort(){return this},async toArray(){return []}};
 const D={collection(name){return {
  async findOne(query){
   if(name==='settings') return {};
   if(query._id?.$ne) return duplicate ? {_id:'other'} : null;
   if(query.referralCode) return null;
   if(query._id==='doc') return {...profile,referralCode:'PRO-WINNER'};
   return profile;
  },
  async updateOne(query){
   writes++;
   assert.deepEqual(JSON.parse(JSON.stringify(query)),{...profile,referralCode:{$in:[null,'']}});
   return {matchedCount:0};
  },
  find(){assert.equal(duplicate,false);return empty}
 }}};
 const bindings={
  '@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>({body,status})},
  '@/lib/jwt':{getUserFromRequest:async()=>({id:'owner',role:'pro'})},
  '@/lib/core-integrity.mjs':{ownsPro:(u,p)=>u.id===p.userId},
  '@/lib/referral-ledger.mjs':{redeemReferral(){},ReferralError:Error},uuid:{v4(){}}
 };
 const route=new vm.SourceTextModule(await readFile(new URL('../app/api/credits/referral/route.js',import.meta.url),'utf8'),{context});
 await route.link(name=>new vm.SyntheticModule(Object.keys(bindings[name]),function(){
  for(const [k,v] of Object.entries(bindings[name])) this.setExport(k,v);
 },{context}));
 await route.evaluate();
 const get=()=>route.namespace.GET({url:'https://example.test/?proId=pro'});
 assert.equal((await get()).status,404);
 assert.equal(writes,0);
 duplicate=false;
 assert.equal((await get()).body.code,'PRO-WINNER');
 assert.equal(writes,1);
});
