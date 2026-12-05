import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MongoClient} from 'mongodb';
import {isolatedTarget} from './isolated-target.mjs';
import {purchaseLead} from '../lib/lead-purchase-ledger.mjs';
import {purchaseBoost} from '../lib/boost-ledger.mjs';
import {claimRefund,refundKey} from '../lib/refund-ledger.mjs';
const {uri,dbName}=isolatedTarget(),client=new MongoClient(uri);
try{
 await client.connect();const D=client.db(dbName),id=randomUUID(),doc={id,leadId:'l'+id,proId:'p'+id,status:'pending_review'},userId='u'+id;
 await D.collection('pro_profiles').insertOne({id:doc.proId,userId,credits:20});
 await D.collection('refund_decisions').insertOne(doc);
 await D.collection('credits_transactions').insertOne({leadId:doc.leadId,proId:doc.proId,type:'reveal',amount:-10});
 const wrap={collection(name){const c=D.collection(name);return new Proxy(c,{get(target,p){const v=target[p];if(typeof v!=='function')return v;if(name==='refund_claims'&&p==='insertOne')return async(...a)=>{await v.apply(target,a);throw Error('interrupted claim');};return v.bind(target);}});}};
 await assert.rejects(claimRefund(wrap,doc,{decision:'admin_full',amount:10,reason:'isolated',adminId:'fixture'}));
 const autoId=randomUUID(),auto={leadId:'l'+autoId,proId:'p'+autoId,status:'fulfillment_pending',decision:'auto_full',refundCredits:10,reason:'isolated automatic decision',createdAt:new Date()};
 auto.id=auto._id='refund:'+refundKey(auto.leadId,auto.proId);
 await D.collection('pro_profiles').insertOne({id:auto.proId,userId:'u'+autoId,credits:20});
 await D.collection('credits_transactions').insertOne({leadId:auto.leadId,proId:auto.proId,type:'reveal',amount:-10});
 await D.collection('refund_decisions').insertOne(auto);
 const boost={id:'boost-'+randomUUID(),userId:'boost-owner-'+randomUUID(),credits:20};
 await D.collection('pro_profiles').insertOne(boost);
 const interrupted={collection(name){const c=D.collection(name);return new Proxy(c,{get(target,k){const v=target[k];if(typeof v!=='function')return v;if(name==='pro_profiles'&&k==='updateOne')return async(...args)=>{await v.apply(target,args);throw Error('lost atomic boost acknowledgement');};return v.bind(target);}});}};
 await assert.rejects(purchaseBoost(interrupted,boost));
 const purchaser={id:'lead-pro-'+randomUUID(),userId:'lead-owner-'+randomUUID(),credits:20},leadId='lead-runtime-'+randomUUID();
 await D.collection('pro_profiles').insertOne(purchaser);
 await D.collection('leads').insertOne({id:leadId,status:'active',revealedBy:[],creditCost:5});
 const lostDebit={collection(name){const c=D.collection(name);return new Proxy(c,{get(t,k){const v=t[k];if(typeof v!=='function')return v;if(name==='pro_profiles'&&k==='updateOne')return async(...a)=>{await v.apply(t,a);throw Error('interrupted lead debit');};return v.bind(t);}});}};
 await assert.rejects(purchaseLead(lostDebit,purchaser,leadId));
 assert.deepEqual((await D.collection('leads').findOne({id:leadId})).revealedBy,[]);
 const deadline=Date.now()+150000;let done=false;
 while(Date.now()<deadline){
  if((await D.collection('refund_claims').findOne({decisionId:id}))?.state==='completed'&&(await D.collection('refund_claims').findOne({decisionId:auto.id}))?.state==='completed'&&!(await D.collection('pro_profiles').findOne({id:boost.id}))?.boostAccountingPending&&(await D.collection('lead_purchase_claims').findOne({leadId,proId:purchaser.id}))?.state==='completed'){done=true;break;}
  await new Promise(r=>setTimeout(r,1000));
 }
 assert.ok(done,'actual Next.js worker failed to recover refund');
 assert.equal((await D.collection('pro_profiles').findOne({id:doc.proId})).credits,30);
 assert.equal(await D.collection('credits_transactions').countDocuments({proId:doc.proId,type:'refund'}),1);
 assert.equal(await D.collection('notifications').countDocuments({userId}),1);
 assert.equal((await D.collection('refund_decisions').findOne({id})).status,'applied');
 assert.equal((await D.collection('pro_profiles').findOne({id:auto.proId})).credits,30);
 assert.equal(await D.collection('credits_transactions').countDocuments({proId:auto.proId,type:'refund'}),1);
 assert.equal((await D.collection('refund_decisions').findOne({id:auto.id})).status,'applied');
 const boosted=await D.collection('pro_profiles').findOne({id:boost.id});
 assert.equal(boosted.credits,10);
 assert.equal(await D.collection('credits_transactions').countDocuments({proId:boost.id,type:'boost',amount:-10}),1);
 assert.equal(await D.collection('notifications').countDocuments({userId:boost.userId,type:'boost'}),1);
 const purchased=await D.collection('leads').findOne({id:leadId});
 assert.deepEqual(purchased.revealedBy,[purchaser.id]);assert.equal(purchased.leadPurchaseHeldCount,0);
 assert.equal((await D.collection('pro_profiles').findOne({id:purchaser.id})).credits,15);
 assert.equal(await D.collection('credits_transactions').countDocuments({leadId,proId:purchaser.id,type:'reveal',amount:-5}),1);
 assert.equal(await D.collection('notifications').countDocuments({userId:purchaser.userId,type:'lead_revealed'}),1);
 console.log('PASS: actual Next.js runtime recovered interrupted lead debit and contact access without request replay');
 console.log('PASS: actual Next.js runtime recovered interrupted boost accounting without replay');
 console.log('PASS: actual Next.js runtime recovered interrupted refund claim and automatic decision before claim');
}finally{await client.close();}
