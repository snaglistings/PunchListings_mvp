import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MongoClient} from 'mongodb';
import {isolatedTarget} from './isolated-target.mjs';
import vm from 'node:vm';
import {purchaseLead,reconcileLeadPurchases} from '../lib/lead-purchase-ledger.mjs';
import {purchaseBoost,reconcileBoosts} from '../lib/boost-ledger.mjs';
import {financialDiscrepancies,historicalPage,encodeHistoricalCursor,decodeHistoricalCursor,historicalEvidence,historicalLeadPage} from '../lib/financial-discrepancies.mjs';
import {readFile} from 'node:fs/promises';
import {claimRefund,reconcileRefunds,refundKey,refundBasis,refundAmount} from '../lib/refund-ledger.mjs';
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
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>({body,status})},'@/lib/jwt':{getUserFromRequest:async()=>({id:fixture.userId,role:'pro'})},'@/lib/guarantee':{evaluateRefund:()=>({decision:'auto_full',refundCredits:10,reason:'isolated',factors:{},readyToProcess:true})},'@/lib/refund-ledger.mjs':{claimRefund,refundKey,refundBasis}};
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
 const I=client.db(dbName+'_financial_index_test');
 try{
  const payments=I.collection('payment_transactions');
  await payments.insertMany([{id:'p1',sessionId:'duplicate'},{id:'p2',sessionId:'duplicate'}]);
  const report=await financialDiscrepancies(I);
  assert.ok(report.findings.some(r=>r.kind==='duplicate_identity'&&r.record==='duplicate'));
  await assert.rejects(payments.createIndex({sessionId:1},{unique:true,partialFilterExpression:{sessionId:{$type:'string'}}}));
  assert.equal(await payments.countDocuments({}),2);
  await payments.deleteMany({}); // disposable fixture only
  await payments.createIndex({sessionId:1},{unique:true,partialFilterExpression:{sessionId:{$type:'string'}}});
  await payments.insertMany([{id:'unbound1'},{id:'unbound2'},{id:'bound',sessionId:'s1'}]);
  await assert.rejects(payments.insertOne({id:'duplicate',sessionId:'s1'}));
  assert.ok((await financialDiscrepancies(I)).indexReview.some(r=>r.collection==='payment_transactions'&&r.field==='sessionId'&&r.unique));
  await I.collection('credits_transactions').insertMany([{_id:'legacy-a',type:'refund',amount:1},{_id:'legacy-b',type:'refund',amount:2}]);
  const first=await historicalPage(I,'refund',{limit:1}),second=await historicalPage(I,'refund',{limit:1,after:first.next});
  assert.equal(first.rows[0]._id,'legacy-a');assert.equal(second.rows[0]._id,'legacy-b');assert.equal(second.hasMore,false);
  assert.equal(await decodeHistoricalCursor(encodeHistoricalCursor(first.next)),'legacy-a');
  const {ObjectId}=await import('mongodb'),oid=new ObjectId();
  assert.equal((await decodeHistoricalCursor(encodeHistoricalCursor(oid))).toHexString(),oid.toHexString());
  await I.collection('credits_transactions').insertOne({_id:oid,type:'refund',amount:3});
  const mixed=await historicalPage(I,'refund',{after:'legacy-b',limit:1});
  assert.equal(mixed.rows[0]._id.toHexString(),oid.toHexString());
  for(const [name,field] of [['credits_transactions','id'],['pro_profiles','id'],['pro_profiles','userId'],['coupons','code'],['refund_decisions','id'],['admin_credit_adjustments','operationId']]){
   const c=I.collection(name);
   await c.createIndex({[field]:1},{unique:true,partialFilterExpression:{[field]:{$type:'string'}}});
   await c.insertOne({[field]:'unique-fixture'});
   await assert.rejects(c.insertOne({[field]:'unique-fixture'}),e=>e.code===11000);
   assert.equal(await c.countDocuments({[field]:'unique-fixture'}),1);
  }
  await I.collection('payment_reversal_events').createIndex({liveMode:1,eventId:1},{unique:true});
  await I.collection('payment_reversal_events').insertMany([{liveMode:false,eventId:'same'},{liveMode:true,eventId:'same'}]);
  await assert.rejects(I.collection('payment_reversal_events').insertOne({liveMode:false,eventId:'same'}),e=>e.code===11000);
  const modeReport=await financialDiscrepancies(I);
  assert.ok(modeReport.indexReview.some(r=>r.collection==='payment_reversal_events'&&r.field==='liveMode,eventId'&&r.unique&&r.duplicateGroups===0));
  assert.ok(!modeReport.findings.some(r=>r.collection==='payment_reversal_events'));
  const before=await I.collection('credits_transactions').countDocuments({});
  const historical=await historicalEvidence(I,'refund',[{_id:'legacy-a',amount:1},{_id:'legacy-b',proId:'missing',leadId:'unknown',amount:2}]);
  assert.ok(historical[0].reviewIssues.includes('missing_account_identifier'));
  assert.ok(historical[1].reviewIssues.includes('purchase_missing_or_ambiguous'));
  assert.equal(await I.collection('credits_transactions').countDocuments({}),before);
  const reviewLead={id:'review-lead',revealedBy:['no-debit'],email:'private@example.invalid',phone:'private'};
  await I.collection('leads').insertOne(reviewLead);
  await I.collection('credits_transactions').insertOne({_id:'orphan-debit',id:'orphan-debit',leadId:'review-lead',proId:'no-access',type:'reveal',amount:-5});
  const debits=await historicalLeadPage(I,'leadDebit'),access=await historicalLeadPage(I,'leadAccess');
  assert.ok(debits.rows.some(r=>r.id==='orphan-debit'&&r.reviewIssues.includes('debit_without_contact_entitlement')));
  const exception=access.rows.find(r=>r.leadId==='review-lead');
  assert.ok(exception.entitlementExceptions.some(r=>r.proId==='no-debit'&&r.reviewIssues.includes('contact_without_unique_debit')));
  assert.equal(exception.email,undefined);assert.equal(exception.phone,undefined);
  assert.equal((await I.collection('leads').findOne({id:'review-lead'})).revealedBy[0],'no-debit');
  assert.equal((await I.collection('credits_transactions').findOne({_id:'orphan-debit'})).amount,-5);
  await I.collection('leads').createIndex({id:1},{unique:true});
  await assert.rejects(I.collection('leads').insertOne({id:'review-lead'}),e=>e.code===11000);
  console.log('PASS: bidirectional historical lead review and isolated lead identity uniqueness');
  console.log('PASS: isolated financial identity constraints, duplicate preservation and mixed BSON historical paging');
 }finally{await I.dropDatabase();}
 const B=client.db(dbName+'_boost_test');
 try{
  const fixture={id:'boost-pro',userId:'boost-owner',credits:20};
  await B.collection('pro_profiles').insertOne(fixture);
  const replies=await Promise.all(Array.from({length:12},()=>purchaseBoost(B,fixture)));
  assert.ok(replies.some(r=>r.status===200));
  assert.equal((await B.collection('pro_profiles').findOne({id:fixture.id})).credits,10);
  assert.equal(await B.collection('credits_transactions').countDocuments({type:'boost'}),1);
  assert.equal(await B.collection('notifications').countDocuments({type:'boost'}),1);
  for(let stage=1;stage<=4;stage++){
   const p={id:'boost-'+stage,userId:'owner-'+stage,credits:20};await B.collection('pro_profiles').insertOne(p);
   let writes=0;
   const W={collection(name){const c=B.collection(name);return new Proxy(c,{get(target,k){const v=target[k];if(typeof v!=='function')return v;if(k!=='updateOne')return v.bind(target);return async(...args)=>{const out=await v.apply(target,args);if(++writes===stage)throw Error('lost acknowledgement');return out;};}});}};
   await assert.rejects(purchaseBoost(W,p));
   await reconcileBoosts(B);await reconcileBoosts(B);
   const after=await B.collection('pro_profiles').findOne({id:p.id});
   assert.equal(after.credits,10);assert.equal(after.boostAccountingPending,undefined);
   assert.equal(await B.collection('credits_transactions').countDocuments({proId:p.id,type:'boost'}),1);
   assert.equal(await B.collection('notifications').countDocuments({userId:p.userId,type:'boost'}),1);
  }
  // Duplicate identities must block debit and retain interrupted accounting evidence.
  const guarded={id:'boost-guarded',userId:'boost-guarded-owner',credits:20};
  await B.collection('pro_profiles').insertOne(guarded);
  const dup=await B.collection('pro_profiles').insertOne({id:guarded.id,userId:'other-boost-owner',credits:40});
  assert.equal((await purchaseBoost(B,guarded)).status,409);
  assert.equal((await B.collection('pro_profiles').findOne({_id:guarded._id})).credits,20);
  await B.collection('pro_profiles').deleteOne({_id:dup.insertedId});
  const interrupted={collection(name){const c=B.collection(name);return new Proxy(c,{get(target,k){const v=target[k];if(typeof v!=='function')return v;if(name==='pro_profiles'&&k==='updateOne')return async(...args)=>{await v.apply(target,args);throw Error('lost debit acknowledgement');};return v.bind(target);}});}};
  await assert.rejects(purchaseBoost(interrupted,guarded));
  const held=await B.collection('pro_profiles').findOne({_id:guarded._id});
  assert.equal(held.credits,10);assert.equal(held.boostAccountingPending.version,2);
  assert.equal(String(held.boostAccountingPending.profileDocumentId),String(guarded._id));
  const replacement=await B.collection('pro_profiles').insertOne({id:guarded.id,userId:guarded.userId,credits:99});
  await reconcileBoosts(B);
  assert.ok((await B.collection('pro_profiles').findOne({_id:guarded._id})).boostAccountingPending);
  assert.equal((await B.collection('pro_profiles').findOne({_id:replacement.insertedId})).credits,99);
  assert.equal(await B.collection('credits_transactions').countDocuments({proId:guarded.id,type:'boost'}),0);
  await B.collection('pro_profiles').deleteOne({_id:replacement.insertedId});
  await B.collection('pro_profiles').updateOne({_id:guarded._id},{$unset:{'boostAccountingPending.nextAttemptAt':1}});
  await reconcileBoosts(B);await reconcileBoosts(B);
  const finished=await B.collection('pro_profiles').findOne({_id:guarded._id});
  const receipt=await B.collection('credits_transactions').findOne({proId:guarded.id,type:'boost'});
  assert.equal(finished.credits,10);assert.equal(finished.boostAccountingPending,undefined);
  assert.equal(String(receipt.profileDocumentId),String(guarded._id));assert.equal(receipt.userId,guarded.userId);
  assert.equal(await B.collection('credits_transactions').countDocuments({proId:guarded.id,type:'boost'}),1);
  console.log('PASS: isolated boost concurrency, four interrupted accounting stages, exact recipient and retained marker');
 }finally{await B.dropDatabase();}
 const L=client.db(dbName+'_lead_purchase_test');
 try{
  await L.collection('services').insertOne({id:'trade-plumbing',slug:'plumbing',creditCost:15});
  await L.collection('skills').insertOne({id:'skill-plumbing',serviceId:'trade-plumbing',slug:'pipe-repair'});
  const mkLead=async(id,cap=5)=>{await L.collection('leads').insertOne({id,status:'active',revealedBy:[],creditCost:15,tradeId:'trade-plumbing',serviceId:'trade-plumbing',requiredSkillIds:['skill-plumbing'],serviceSlug:'plumbing',lat:33.7,lng:-84.4});await L.collection('lead_scores').insertOne({leadId:id,maxBuyers:cap});};
  const mkPro=async(id)=>{const qualifications=[{tradeId:'trade-plumbing',skillIds:['skill-plumbing']}];const p={id,userId:'u-'+id,credits:30,lat:33.7,lng:-84.4,services:['plumbing'],taxonomyVersion:1,qualifications,autoMatch:{enabled:true,radiusMiles:20,maxCreditCost:20,selections:qualifications}};await L.collection('users').insertOne({id:p.userId,role:'pro',status:'active'});await L.collection('pro_profiles').insertOne(p);return p;};
  await mkLead('cap',99);
  const pros=await Promise.all(Array.from({length:12},(_,i)=>mkPro('p'+i)));
  const calls=await Promise.all(pros.map(p=>purchaseLead(L,p,'cap')));
  assert.equal(calls.filter(r=>r.status===200).length,5);
  assert.equal((await L.collection('leads').findOne({id:'cap'})).revealedBy.length,5);
  assert.equal(await L.collection('credits_transactions').countDocuments({leadId:'cap',type:'reveal'}),5);
  for(const p of pros){const l=await L.collection('leads').findOne({id:'cap'});assert.equal((await L.collection('pro_profiles').findOne({id:p.id})).credits,l.revealedBy.includes(p.id)?15:30);}
  await mkLead('same');const same=await mkPro('same');
  const repeated=await Promise.all(Array.from({length:12},()=>purchaseLead(L,same,'same')));
  assert.ok(repeated.every(r=>r.status===200));
  assert.equal((await L.collection('pro_profiles').findOne({id:same.id})).credits,15);
  assert.equal(await L.collection('credits_transactions').countDocuments({leadId:'same'}),1);
  await mkLead('auto');const auto=await mkPro('auto');
  await Promise.all([purchaseLead(L,auto,'auto','auto'),purchaseLead(L,auto,'auto','manual')]);
  const autoTx=await L.collection('credits_transactions').find({leadId:'auto'}).toArray();
  const debit=autoTx.find(x=>['auto_reveal','reveal'].includes(x.type));
  assert.equal(autoTx.filter(x=>['auto_reveal','reveal'].includes(x.type)).length,1);
  assert.equal((await L.collection('pro_profiles').findOne({id:auto.id})).credits,debit.type==='auto_reveal'?17:15);
  for(let stage=1;stage<=8;stage++){
   const id='lost-'+stage,p=await mkPro(id);await mkLead(id);
   let writes=0;
   const W={collection(name){const c=L.collection(name);return new Proxy(c,{get(target,k){const v=target[k];if(typeof v!=='function')return v;if(!['insertOne','updateOne'].includes(k))return v.bind(target);return async(...args)=>{const out=await v.apply(target,args);if(++writes===stage)throw Error('lost acknowledgement');return out;};}});}};
   await assert.rejects(purchaseLead(W,p,id));
   await reconcileLeadPurchases(L);await reconcileLeadPurchases(L);
   assert.equal((await L.collection('pro_profiles').findOne({id:p.id})).credits,15);
   const l=await L.collection('leads').findOne({id});assert.deepEqual(l.revealedBy,[p.id]);assert.equal(l.leadPurchaseHeldCount,0);
   assert.equal(await L.collection('credits_transactions').countDocuments({leadId:id,type:'reveal'}),1);
   assert.equal(await L.collection('notifications').countDocuments({userId:p.userId}),1);
   assert.equal((await L.collection('lead_purchase_claims').findOne({leadId:id,proId:p.id})).state,'completed');
  }
  await mkLead('lower',2);
  const low=await Promise.all(pros.slice(0,3).map(p=>purchaseLead(L,p,'lower')));
  assert.equal(low.filter(x=>x.status===200).length,2);
  const wallet=await mkPro('wallet');await L.collection('pro_profiles').updateOne({id:wallet.id},{$set:{credits:15}});
  await mkLead('wallet-a');await mkLead('wallet-b');
  const competing=await Promise.all([purchaseLead(L,wallet,'wallet-a'),purchaseLead(L,wallet,'wallet-b')]);
  assert.equal(competing.filter(x=>x.status===200).length,1);
  assert.equal((await L.collection('pro_profiles').findOne({id:wallet.id})).credits,0);
  const denied=competing[0].status===200?'wallet-b':'wallet-a';
  assert.deepEqual((await L.collection('leads').findOne({id:denied})).revealedBy,[]);
  assert.equal((await L.collection('leads').findOne({id:denied})).leadPurchaseHeldCount??0,0);
  await L.collection('pro_profiles').updateOne({id:wallet.id},{$set:{credits:15}});
  assert.equal((await purchaseLead(L,wallet,denied)).status,200);
  assert.equal((await L.collection('pro_profiles').findOne({id:wallet.id})).credits,0);
  const held=await mkPro('held');await mkLead('held');
  const H={collection(name){const c=L.collection(name);return new Proxy(c,{get(t,k){const v=t[k];if(typeof v!=='function')return v;if(name==='leads'&&k==='updateOne')return async(...a)=>{await v.apply(t,a);throw Error('reservation acknowledgement lost');};return v.bind(t);}});}};
  await assert.rejects(purchaseLead(H,held,'held'));
  const reserved=await L.collection('leads').findOne({id:'held'});
  assert.deepEqual(reserved.revealedBy,[]);assert.equal(reserved.leadPurchaseHeldCount,1);
  assert.equal((await L.collection('pro_profiles').findOne({id:held.id})).credits,30);
  assert.equal((await L.collection('leads').updateOne({id:'held',leadPurchaseHeldCount:{$in:[null,0]}},{$set:{status:'cancelled'}})).modifiedCount,0);
  await reconcileLeadPurchases(L);
  assert.deepEqual((await L.collection('leads').findOne({id:'held'})).revealedBy,[held.id]);
  for(let stage=1;stage<=9;stage++){
   const id='auto-lost-'+stage,p=await mkPro(id);await mkLead(id);let writes=0;
   const W={collection(name){const c=L.collection(name);return new Proxy(c,{get(t,k){const v=t[k];if(typeof v!=='function')return v;if(!['insertOne','updateOne'].includes(k))return v.bind(t);return async(...a)=>{const out=await v.apply(t,a);if(++writes===stage)throw Error('lost automatic acknowledgement');return out;};}});}};
   await assert.rejects(purchaseLead(W,p,id,'auto'));
   await reconcileLeadPurchases(L);
   assert.equal((await L.collection('pro_profiles').findOne({id:p.id})).credits,17);
   assert.equal(await L.collection('credits_transactions').countDocuments({leadId:id,type:'auto_reveal',amount:-15}),1);
   assert.equal(await L.collection('credits_transactions').countDocuments({leadId:id,type:'auto_match_bonus',amount:2}),1);
   assert.deepEqual((await L.collection('leads').findOne({id})).revealedBy,[p.id]);
  }
  // Approved net-credit guarantee accounting, real purchase and refund ledgers.
  for(const decision of ['admin_full','admin_partial','auto_full','auto_partial']){
   const id='net-'+decision,p=await mkPro(id);await mkLead(id);
   assert.equal((await purchaseLead(L,p,id,'auto')).status,200);
   const basis=await refundBasis(L,id,p.id);assert.deepEqual([basis.gross,basis.bonus,basis.cost],[15,2,13]);
   const doc={id:'refund:'+refundKey(id,p.id),leadId:id,proId:p.id,status:'pending_review'};
   await L.collection('refund_decisions').insertOne(doc);
   const amount=refundAmount(decision,basis.cost);
   assert.equal(amount,decision.endsWith('full')?13:7);
   await assert.rejects(claimRefund(L,doc,{decision,amount:15,reason:'gross not permitted'}));
   await Promise.allSettled(Array.from({length:12},()=>claimRefund(L,doc,{decision,amount,reason:'approved net policy'})));
   await claimRefund(L,doc,{decision,amount,reason:'approved net policy'});
   assert.equal((await L.collection('pro_profiles').findOne({id:p.id})).credits,17+amount);
   assert.equal(await L.collection('credits_transactions').countDocuments({leadId:id,type:'refund',amount}),1);
  }
  const dup=await mkPro('net-ambiguous-owner');await mkLead('net-ambiguous-owner');
  assert.equal((await purchaseLead(L,dup,'net-ambiguous-owner','auto')).status,200);
  const duplicateDoc={id:'refund:'+refundKey('net-ambiguous-owner',dup.id),leadId:'net-ambiguous-owner',proId:dup.id,status:'pending_review'};
  await L.collection('refund_decisions').insertOne(duplicateDoc);
  await L.collection('pro_profiles').insertOne({id:dup.id,userId:'unrelated-refund-owner',credits:40});
  await assert.rejects(claimRefund(L,duplicateDoc,{decision:'admin_full',amount:13,reason:'ambiguous owner'}),/ambiguous/);
  assert.equal(await L.collection('refund_claims').countDocuments({leadId:duplicateDoc.leadId}),0);
  assert.equal((await L.collection('pro_profiles').findOne({id:dup.id,userId:dup.userId})).credits,17);
  assert.equal((await L.collection('pro_profiles').findOne({userId:'unrelated-refund-owner'})).credits,40);
  const badBonus=await mkPro('net-conflicting-bonus');await mkLead('net-conflicting-bonus');
  assert.equal((await purchaseLead(L,badBonus,'net-conflicting-bonus','auto')).status,200);
  await L.collection('credits_transactions').updateOne({leadId:'net-conflicting-bonus',type:'auto_match_bonus'},{$set:{amount:3}});
  await assert.rejects(refundBasis(L,'net-conflicting-bonus',badBonus.id),/promotional evidence/);
  assert.equal((await L.collection('pro_profiles').findOne({id:badBonus.id})).credits,17);
  console.log('PASS: net refund rejects ambiguous account and conflicting bonus without financial writes');
  const hist=await mkPro('historical-auto');await mkLead('historical-auto');
  await L.collection('credits_transactions').insertMany([{leadId:'historical-auto',proId:hist.id,type:'auto_reveal',amount:-15},{leadId:'historical-auto',proId:hist.id,type:'auto_match_bonus',amount:1.5}]);
  await assert.rejects(refundBasis(L,'historical-auto',hist.id));
  assert.equal((await L.collection('pro_profiles').findOne({id:hist.id})).credits,30);
  assert.equal(await L.collection('credits_transactions').countDocuments({leadId:'historical-auto',type:'refund'}),0);
  console.log('PASS: approved net-credit full and partial guarantee refunds, concurrent replay, gross rejection and historical read-only review');
  console.log('PASS: durable lead purchases, buyer caps, competing wallets, contact gating, manual/automatic collision and 17 interrupted stages');
 }finally{await L.dropDatabase();}
 await D.dropDatabase();
 console.log('PASS: real Mongo refund concurrency and six interrupted write stages');
}finally{await client.close();}
