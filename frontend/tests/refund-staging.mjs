import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MongoClient} from 'mongodb';
import {isolatedTarget} from './isolated-target.mjs';
import {claimRefund,reconcileRefunds} from '../lib/refund-ledger.mjs';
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
 await D.dropDatabase();
 console.log('PASS: real Mongo refund concurrency and six interrupted write stages');
}finally{await client.close();}
