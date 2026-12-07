import test from 'node:test';
import assert from 'node:assert/strict';
import {ownedHistoryProfile} from '../lib/core-integrity.mjs';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

for (const path of ['credits/history','pro/activity','pro/guarantees']) test(path+' requires one identifiable ledger recipient', async () => {
 const context = vm.createContext({URL});
 let duplicate = true;
 let profile = {_id:'doc',id:'pro',userId:'owner'};
 let ledgerReads = 0;
 const database = {collection(name) {
  if(name === 'pro_profiles') return {async findOne(query) {
   if (!query._id) return query.userId === 'owner' ? profile : null;
   assert.ok(query.$or.some(x=>x.id==='pro'));
   assert.equal(query._id.$ne,'doc');
   return duplicate ? {_id:'other'} : null;
  }};
  assert.ok(['credits_transactions','invoices','quotes'].includes(name));
  return {find(query) {
   if (name === 'credits_transactions') ledgerReads++;
   assert.equal(query.proId,'pro');
   const cursor = {limit:() => cursor, toArray:async () => path === 'credits/history' ? [{amount:3}] : []};
   return {sort:() => cursor};
  }};
 }};
 const bindings = {
  '@/lib/api-helpers':{db:async () => database,json:(body,status=200) => ({body,status}),stripPwd:row => row},
  '@/lib/jwt':{getUserFromRequest:async () => ({id:'owner',role:'pro'})},
  '@/lib/core-integrity.mjs':{ownedHistoryProfile},
  '@/lib/refund-ledger.mjs':{refundBasis(){}},
  '@/lib/guarantee':{evaluateRefund(){}}
 };
 const route = new vm.SourceTextModule(await readFile(new URL('../app/api/'+path+'/route.js',import.meta.url),'utf8'),{context});
 await route.link(name => new vm.SyntheticModule(Object.keys(bindings[name]),function(){
  for(const [key,value] of Object.entries(bindings[name])) this.setExport(key,value);
 },{context}));
 await route.evaluate();
 const get = () => route.namespace.GET({url:'https://example.test/?proId=pro'});
 assert.equal((await get()).status,404);
 assert.equal(ledgerReads,0);
 duplicate = false;
 assert.equal((await get()).status,200);
 profile = {_id:'doc',userId:'owner'};
 assert.equal((await get()).status,404);
 assert.equal(ledgerReads,1);
});
