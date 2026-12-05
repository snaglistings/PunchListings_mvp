/** Read-only bounded accounting review. No historical mutations. */
export async function financialDiscrepancies(D,limit=50){
 const findings=[];
 const bounded=Math.max(1,Math.min(100,limit));
 const groups=[
 ['payment_transactions','sessionId'],['payment_transactions','id'],['credits_transactions','id'],
 ['pro_profiles','id'],['pro_profiles','userId'],['coupons','code'],['refund_decisions','id'],
 ['admin_credit_adjustments','operationId'],['payment_reversal_events','eventId']
 ];
 const indexReview=[];
 for(const [collection,field] of groups){
  const c=D.collection(collection);
  const duplicates=await c.aggregate([{$match:{[field]:{$type:'string',$ne:''}}},{$group:{_id:'$'+field,count:{$sum:1}}},{$match:{count:{$gt:1}}},{$sort:{count:-1,_id:1}},{$limit:bounded}],{maxTimeMS:5000}).toArray();
  const indexes=await c.listIndexes().toArray().catch(e=>{if(e.code===26)return [];throw e;});
  indexReview.push({collection,field,unique:indexes.some(i=>i.unique&&Object.keys(i.key).length===1&&i.key[field]===1),duplicateGroups:duplicates.length,truncated:duplicates.length===bounded});
  for(const r of duplicates)findings.push({kind:'duplicate_identity',collection,field,record:r._id,count:r.count});
 }
 const checks=[
 ['payment_transactions',{fulfillmentVersion:1,fulfillmentState:'completed'},'payment'],
 ['refund_claims',{state:'completed'},'refund'],
 ['referral_redemptions',{state:'completed'},'referral'],
 ['admin_credit_adjustments',{state:'completed'},'adjustment']
 ];
 const {createHash}=await import('node:crypto');
 const coverage=[];
 for(const [collection,filter,kind] of checks){
  const rows=await D.collection(collection).find(filter).sort({_id:1}).limit(bounded+1).toArray();
  coverage.push({collection,scanned:Math.min(rows.length,bounded),truncated:rows.length>bounded});
  for(const r of rows.slice(0,bounded)){
   let expected=[];
   if(kind==='payment'&&typeof r.sessionId==='string'){
    const k=createHash('sha256').update(r.sessionId).digest('hex');
    expected=[['stripe:'+k+':purchase',r.proId,r.credits]];
    if(r.couponBonus>0)expected.push(['stripe:'+k+':coupon',r.proId,r.couponBonus]);
   }else if(kind==='refund'&&r.amount>0)expected=[['refund:'+r._id,r.proId,r.amount]];
   else if(kind==='referral')expected=[['referral:'+r._id+':referee',r.profileId,r.refereeBonus],['referral:'+r._id+':referrer',r.referrerId,r.referrerBonus]];
   else if(kind==='adjustment')expected=[['admin-adjust:'+r._id,r.proId,r.amount]];
   for(const [id,proId,amount] of expected){
    const tx=await D.collection('credits_transactions').findOne({_id:id},{projection:{proId:1,amount:1}});
    if(!tx||tx.proId!==proId||tx.amount!==amount)findings.push({kind:tx?'conflicting_ledger':'missing_ledger',collection,record:String(r._id),expectedId:id,proId,amount});
   }
  }
 }
 return {findings:findings.slice(0,bounded),findingsDetected:findings.length,truncated:findings.length>bounded,coverage,indexReview,notice:'Bounded read-only review candidates, not a complete balance certification. No records changed.'};
}

// Export a page of historical candidates using a stable BSON _id cursor.
export async function historicalPage(D,kind,{after=null,limit=100}={}){
 const filters={payment:['payment_transactions',{fulfillmentVersion:{$ne:1},paymentStatus:'paid'}],referral:['credits_transactions',{type:'referral_bonus',_id:{$not:/^referral:/}}],refund:['credits_transactions',{type:'refund',_id:{$not:/^refund:/}}]};
 if(!Object.hasOwn(filters,kind)||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Invalid historical review request');
 const [collection,filter]=filters[kind];
 const cursorFilter={$expr:{$gt:['$_id',{$literal:after}]}};
 const q=after===null?filter:{$and:[filter,cursorFilter]};
 const rows=await D.collection(collection).find(q,{projection:{id:1,proId:1,amount:1,credits:1,sessionId:1,leadId:1,refundDecisionId:1,'meta.referredProId':1,'meta.referrerProId':1,createdAt:1}}).sort({_id:1}).limit(limit+1).toArray();
 return {rows:rows.slice(0,limit),hasMore:rows.length>limit,next:rows.length>limit?rows[limit-1]._id:null};
}

// Only supported identifier types are accepted across the HTTP boundary.
export function encodeHistoricalCursor(id){
 if(id===null)return null;
 if(typeof id==='string'&&id.length<=512)return 's:'+id;
 if(id?._bsontype==='ObjectId'&&typeof id.toHexString==='function')return 'o:'+id.toHexString();
 throw Error('Unsupported historical identifier; export requires review');
}
export async function decodeHistoricalCursor(raw){
 if(raw===null)return null;
 if(typeof raw!=='string'||raw.length>514)throw Error('Invalid historical cursor');
 if(raw.startsWith('s:'))return raw.slice(2);
 if(/^o:[a-f0-9]{24}$/i.test(raw)){
  const {ObjectId}=await import('mongodb');return new ObjectId(raw.slice(2));
 }
 throw Error('Invalid historical cursor');
}
