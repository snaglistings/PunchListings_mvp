import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MongoClient} from 'mongodb';
import {isolatedTarget} from './isolated-target.mjs';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {claimRefund,reconcileRefunds,refundKey} from '../lib/refund-ledger.mjs';
const {uri,dbName}=isolatedTarget(),client=new MongoClient(uri);
try{
 await client.connect();const D=client.db(dbName+'_refund_test');
 const make=async()=>{
  const id=randomUUID(),doc={id,leadId:'l'+id,proId:'p'+id,status:'pending_review'},userId='u'+id;
  await D.collection('pro_profiles').insertOne({id:doc.proId,userId,credits:20});
  await D.collection('refund_decisions').insertOne(doc);
  await D.collection('credits_transactions').insertOne({leadId:doc.leadId,proId:doc.proId,type:'reveal',amount:-10});
  return {doc,userId};
 };
 const args={decision:'admin_full',amount:10,reason:'isolated',adminId:'fixture'};
 const verify=async({doc,userId})=>{
  assert.equal((await D.collection('pro_profiles').findOne({id:doc.proId})).credits,30);
  assert.equal(await D.collection('credits_transactions').countDocuments({proId:doc.proId,type:'refund'}),1);
  assert.equal(await D.collection('notifications').countDocuments({userId}),1);
  assert.equal((await D.collection('refund_decisions').findOne({id:doc.id})).status,'applied');
 };
 const x=await make();
 await Promise.allSettled(Array.from({length:12},()=>claimRefund(D,x.doc,args)));
 await claimRefund(D,x.doc,args);await verify(x);
 await assert.rejects(claimRefund(D,x.doc,{...args,amount:5,decision:'admin_partial'}));
 for(let stage=1;stage<=6;stage++){
  const y=await make();let writes=0;
  const wrap={collection(name){const c=D.collection(name);return new Proxy(c,{get(target,p){const v=target[p];if(typeof v!=='function')return v;if(!['updateOne','insertOne'].includes(p))return v.bind(target);return async(...a)=>{const result=await v.apply(target,a);if(++writes===stage)throw Error('lost acknowledgement');return result;};}});}};
  await assert.rejects(claimRefund(wrap,y.doc,args));
  await reconcileRefunds(D);await claimRefund(D,y.doc,args);await verify(y);
 }
 // Exercise the actual legacy route module with real MongoDB and real refund ledger;
 // substitute only the authenticated actor and deterministic rules-engine result.
 const fixture=await make();
 await D.collection('refund_decisions').deleteOne({id:fixture.doc.id});
 await D.collection('leads').insertOne({id:fixture.doc.leadId,revealedBy:[fixture.doc.proId]});
 await D.collection('lead_scores').insertOne({leadId:fixture.doc.leadId,leadType:'guaranteed'});
 await D.collection('credits_transactions').updateOne({leadId:fixture.doc.leadId},{$set:{createdAt:new Date(Date.now()-80*3600000)}});
 const ctx=vm.createContext({Date,Request,Response,URL});
 const src=await readFile(new URL('../app/api/leads/[id]/refund/process/route.js',import.meta.url),'utf8');
 const mod=new vm.SourceTextModule(src,{context:ctx});
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>({body,status})},'@/lib/jwt':{getUserFromRequest:async()=>({id:fixture.userId,role:'pro'})},'@/lib/guarantee':{evaluateRefund:()=>({decision:'auto_full',refundCredits:10,reason:'isolated',factors:{},readyToProcess:true})},'@/lib/refund-ledger.mjs':{claimRefund,refundKey}};
 await mod.link(async spec=>{const v=deps[spec];return new vm.SyntheticModule(Object.keys(v),function(){for(const [k,x] of Object.entries(v))this.setExport(k,x)},{context:ctx});});
 await mod.evaluate();
 const invoke=()=>mod.namespace.POST(new Request('https://example.test/refund',{method:'POST',body:JSON.stringify({proId:fixture.doc.proId})}),{params:Promise.resolve({id:fixture.doc.leadId})});
 const responses=await Promise.all(Array.from({length:12},invoke));
 assert.ok(responses.some(r=>r.status===200));
 assert.ok(responses.every(r=>[200,503].includes(r.status)));
 const applied=await D.collection('refund_decisions').findOne({leadId:fixture.doc.leadId,proId:fixture.doc.proId});
 assert.equal(applied.status,'applied');
 assert.equal(await D.collection('refund_decisions').countDocuments({leadId:fixture.doc.leadId,proId:fixture.doc.proId}),1);
 await verify({...fixture,doc:{...fixture.doc,id:applied.id}});
 assert.equal((await invoke()).status,200);
 await D.dropDatabase();
 console.log('PASS: real Mongo refund concurrency and six interrupted write stages');
}finally{await client.close();}
