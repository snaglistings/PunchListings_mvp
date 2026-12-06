import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MongoClient} from 'mongodb';
import {isolatedTarget} from './isolated-target.mjs';
import {claimAdjustment,reconcileAdjustments} from '../lib/admin-adjustment-ledger.mjs';
const {uri,dbName}=isolatedTarget(),client=new MongoClient(uri);
const actor={id:'fixture-admin',role:'admin'};
try{
 await client.connect();const D=client.db(dbName+'_adjustment_test');
 const make=async(amount=10)=>{
  const proId=randomUUID(),userId=randomUUID();
  await D.collection('pro_profiles').insertOne({id:proId,userId,credits:20});
  return {operationId:randomUUID(),proId,amount,type:amount<0?'admin_deduct':'admin_grant',reason:'isolated'};
 };
 const verify=async(b)=>{
  const p=await D.collection('pro_profiles').findOne({id:b.proId});
  assert.equal(p.credits,20+b.amount);
  assert.equal(await D.collection('credits_transactions').countDocuments({operationId:b.operationId}),1);
  assert.equal(await D.collection('notifications').countDocuments({userId:p.userId}),1);
  assert.equal(await D.collection('audit_logs').countDocuments({operationId:b.operationId}),1);
  assert.equal((await D.collection('admin_credit_adjustments').findOne({operationId:b.operationId})).state,'completed');
 };
 for(const amount of [10,-10]){
  const b=await make(amount);
  await Promise.all(Array.from({length:12},()=>claimAdjustment(D,actor,b)));
  await verify(b);
  await assert.rejects(claimAdjustment(D,actor,{...b,reason:'conflicting'}));
  await assert.rejects(claimAdjustment(D,{id:'another',role:'admin'},b));
 }
 const b=await make();
 await assert.rejects(claimAdjustment(D,{id:'pro',role:'pro'},b));
 for(const amount of [1.5,'10',0,-1,100001])await assert.rejects(claimAdjustment(D,actor,{...b,amount}));
 await assert.rejects(claimAdjustment(D,actor,{...b,amount:-21,type:'admin_deduct'}));
 for(let stage=1;stage<=6;stage++){
  const y=await make();let writes=0;
  const wrapped={collection(name){const c=D.collection(name);return new Proxy(c,{get(target,p){const v=target[p];if(typeof v!=='function')return v;if(!['insertOne','updateOne'].includes(p))return v.bind(target);return async(...args)=>{const r=await v.apply(target,args);if(++writes===stage)throw Error('lost acknowledgement');return r;};}});}};
  await assert.rejects(claimAdjustment(wrapped,actor,y));
  await reconcileAdjustments(D);await verify(y);
 }
 // Distinct concurrent deductions against one wallet: rejection is permanent.
 const debit=await make(-15),other={...debit,operationId:randomUUID()};
 const outcomes=await Promise.allSettled([claimAdjustment(D,actor,debit),claimAdjustment(D,actor,other)]);
 assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
 const rejected=outcomes[0].status==='rejected'?debit:other;
 assert.equal((await D.collection('admin_credit_adjustments').findOne({operationId:rejected.operationId})).state,'rejected');
 assert.equal((await D.collection('pro_profiles').findOne({id:debit.proId})).credits,5);
 await D.collection('pro_profiles').updateOne({id:debit.proId},{$inc:{credits:20}});
 await reconcileAdjustments(D);
 await assert.rejects(claimAdjustment(D,actor,rejected),e=>e.terminal===true);
 assert.equal((await D.collection('pro_profiles').findOne({id:debit.proId})).credits,25);
 assert.equal(await D.collection('credits_transactions').countDocuments({operationId:rejected.operationId}),0);
 assert.equal(await D.collection('audit_logs').countDocuments({operationId:rejected.operationId,action:'credits.admin_adjust_rejected'}),1);
 // Lost acknowledgement after a terminal rejection marker.
 const denied=await make(-25);
 const Lost={collection(name){const c=D.collection(name);return new Proxy(c,{get(t,k){const v=t[k];if(typeof v!=='function')return v;if(name==='pro_profiles'&&k==='updateOne')return async(...args)=>{await v.apply(t,args);throw Error('lost rejection acknowledgement');};return v.bind(t);}});}};
 await assert.rejects(claimAdjustment(Lost,actor,denied));
 await D.collection('pro_profiles').updateOne({id:denied.proId},{$inc:{credits:20}});
 await reconcileAdjustments(D);
 assert.equal((await D.collection('admin_credit_adjustments').findOne({operationId:denied.operationId})).state,'rejected');
 assert.equal((await D.collection('pro_profiles').findOne({id:denied.proId})).credits,40);
 assert.equal(await D.collection('credits_transactions').countDocuments({operationId:denied.operationId}),0);
 console.log('PASS: terminal administrator debit rejection survives concurrency, top-up and lost acknowledgement');
 // A pending claim cannot be applied to a newly created replacement profile.
 const replaced=await make(8);
 const original=await D.collection('pro_profiles').findOne({id:replaced.proId});
 const LostClaim={collection(name){const c=D.collection(name);return new Proxy(c,{get(target,k){const v=target[k];if(typeof v!=='function')return v;if(name==='admin_credit_adjustments'&&k==='insertOne')return async(...a)=>{await v.apply(target,a);throw Error('lost claim acknowledgement');};return v.bind(target);}});}};
 await assert.rejects(claimAdjustment(LostClaim,actor,replaced));
 await D.collection('pro_profiles').deleteOne({_id:original._id});
 const replacement=await D.collection('pro_profiles').insertOne({id:original.id,userId:original.userId,credits:90});
 await assert.rejects(claimAdjustment(D,actor,replaced));
 await reconcileAdjustments(D);
 assert.equal((await D.collection('pro_profiles').findOne({_id:replacement.insertedId})).credits,90);
 assert.equal((await D.collection('admin_credit_adjustments').findOne({operationId:replaced.operationId})).state,'pending');
 assert.equal(await D.collection('credits_transactions').countDocuments({operationId:replaced.operationId}),0);
 console.log('PASS: pending adjustment retains original document identity on replacement');
 // Actual runtime recovery of an acknowledged durable claim in the main isolated DB.
 const R=client.db(dbName),proId=randomUUID(),userId=randomUUID(),op={operationId:randomUUID(),proId,amount:7,type:'admin_grant',reason:'runtime fixture'};
 await R.collection('pro_profiles').insertOne({id:proId,userId,credits:20});
 const W={collection(name){const c=R.collection(name);return new Proxy(c,{get(target,p){const v=target[p];if(typeof v!=='function')return v;if(name==='admin_credit_adjustments'&&p==='insertOne')return async(...a)=>{await v.apply(target,a);throw Error('lost claim acknowledgement');};return v.bind(target);}});}};
 await assert.rejects(claimAdjustment(W,actor,op));
 const deadline=Date.now()+150000;let done=false;
 while(Date.now()<deadline){if((await R.collection('admin_credit_adjustments').findOne({operationId:op.operationId}))?.state==='completed'){done=true;break;}await new Promise(r=>setTimeout(r,1000));}
 assert.ok(done,'actual Next.js adjustment recovery failed');
 assert.equal((await R.collection('pro_profiles').findOne({id:proId})).credits,27);
 assert.equal(await R.collection('credits_transactions').countDocuments({operationId:op.operationId}),1);
 assert.equal(await R.collection('audit_logs').countDocuments({operationId:op.operationId}),1);
 await D.dropDatabase();
 console.log('PASS: administrator concurrent grants/deductions, six interrupted writes and actual runtime recovery');
}finally{await client.close();}
