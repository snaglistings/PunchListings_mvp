/** Read-only bounded accounting review. No historical mutations. */
export async function financialDiscrepancies(D,limit=50){
 const findings=[];
 const bounded=Math.max(1,Math.min(100,limit));
 const groups=[
 ['payment_transactions','sessionId'],['payment_transactions','id'],['credits_transactions','id'],
 ['pro_profiles','id'],['pro_profiles','userId'],['coupons','code'],['refund_decisions','id'],
 ['admin_credit_adjustments','operationId']
 ];
 const indexReview=[];
 for(const [collection,field] of groups){
  const c=D.collection(collection);
  const duplicates=await c.aggregate([{$match:{[field]:{$type:'string',$ne:''}}},{$group:{_id:'$'+field,count:{$sum:1}}},{$match:{count:{$gt:1}}},{$sort:{count:-1,_id:1}},{$limit:bounded}],{maxTimeMS:5000}).toArray();
  const indexes=await c.listIndexes().toArray().catch(e=>{if(e.code===26)return [];throw e;});
  indexReview.push({collection,field,unique:indexes.some(i=>i.unique&&Object.keys(i.key).length===1&&i.key[field]===1),duplicateGroups:duplicates.length,truncated:duplicates.length===bounded});
  for(const r of duplicates)findings.push({kind:'duplicate_identity',collection,field,record:r._id,count:r.count});
 }
 const reversalCollection=D.collection('payment_reversal_events');
 const modeDuplicates=await reversalCollection.aggregate([{$match:{eventId:{$type:'string',$ne:''},liveMode:{$type:'bool'}}},{$group:{_id:{liveMode:'$liveMode',eventId:'$eventId'},count:{$sum:1}}},{$match:{count:{$gt:1}}},{$sort:{count:-1,'_id.liveMode':1,'_id.eventId':1}},{$limit:bounded}],{maxTimeMS:5000}).toArray();
 const reversalIndexes=await reversalCollection.listIndexes().toArray().catch(e=>{if(e.code===26)return [];throw e;});
 indexReview.push({collection:'payment_reversal_events',field:'liveMode,eventId',unique:reversalIndexes.some(i=>i.unique&&Object.keys(i.key).length===2&&i.key.liveMode===1&&i.key.eventId===1),duplicateGroups:modeDuplicates.length,truncated:modeDuplicates.length===bounded});
 for(const r of modeDuplicates)findings.push({kind:'duplicate_identity',collection:'payment_reversal_events',field:'liveMode,eventId',record:(r._id.liveMode?'live:':'test:')+r._id.eventId,count:r.count});
 const checks=[
 ['payment_transactions',{fulfillmentVersion:1,fulfillmentState:'completed'},'payment'],
 ['refund_claims',{state:'completed'},'refund'],
 ['referral_redemptions',{state:'completed'},'referral'],
 ['admin_credit_adjustments',{state:'completed'},'adjustment'],
 ['lead_purchase_claims',{state:'completed'},'leadPurchase']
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
   else if(kind==='leadPurchase'){expected=[['lead-purchase:'+r._id,r.proId,-r.cost]];if(r.bonus>0)expected.push(['lead-purchase:'+r._id+':bonus',r.proId,r.bonus]);}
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
 const rows=await D.collection(collection).find(q,{projection:{id:1,proId:1,amount:1,amountCents:1,currency:1,liveMode:1,paymentStatus:1,credits:1,sessionId:1,leadId:1,refundDecisionId:1,'meta.referredProId':1,'meta.referrerProId':1,createdAt:1}}).sort({_id:1}).limit(limit+1).toArray();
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

// Historical comparison is intentionally conservative: missing evidence is not
// permission to write or a certification that the original transaction was valid.
export async function historicalEvidence(D,kind,rows){
 const output=[];
 for(const row of rows){
  const issues=[];
  const validPro=typeof row.proId==='string'&&row.proId.length>0;
  if(!validPro)issues.push('missing_account_identifier');
  else{
   const matches=await D.collection('pro_profiles').find({id:row.proId},{projection:{_id:1}}).limit(2).toArray();
   if(matches.length!==1)issues.push('account_missing_or_ambiguous');
  }
  if(kind==='payment'){
   if(typeof row.sessionId!=='string'||!row.sessionId)issues.push('missing_provider_session');
   if(!Number.isSafeInteger(row.credits)||row.credits<=0)issues.push('invalid_credit_quantity');
   issues.push('external_provider_evidence_required');
  }else if(kind==='refund'){
   if(!Number.isSafeInteger(row.amount)||row.amount<=0)issues.push('invalid_refund_amount');
   if(typeof row.leadId!=='string'||!row.leadId||!validPro)issues.push('missing_purchase_link');
   else{
    const q={leadId:row.leadId,proId:row.proId};
    const reveals=await D.collection('credits_transactions').find({...q,type:{$in:['reveal','auto_reveal']}},{projection:{amount:1}}).limit(2).toArray();
    if(reveals.length!==1||!Number.isSafeInteger(reveals[0].amount)||reveals[0].amount>=0)issues.push('purchase_missing_or_ambiguous');
    else if(row.amount> -reveals[0].amount)issues.push('refund_exceeds_purchase');
    const decisions=await D.collection('refund_decisions').find({...q,status:'applied'},{projection:{refundCredits:1,id:1}}).limit(2).toArray();
    if(decisions.length!==1||decisions[0].refundCredits!==row.amount||(row.refundDecisionId&&decisions[0].id!==row.refundDecisionId))issues.push('decision_missing_or_conflicting');
    const duplicate=await D.collection('credits_transactions').find({...q,type:'refund'},{projection:{_id:1}}).limit(2).toArray();
    if(duplicate.length>1)issues.push('multiple_refund_records');
   }
  }else if(kind==='referral'){
   if(!Number.isSafeInteger(row.amount)||row.amount<=0)issues.push('invalid_referral_amount');
   const referrer=row.meta?.referrerProId,referee=row.meta?.referredProId;
   if(!validPro||Boolean(referrer)===Boolean(referee)||typeof(referrer||referee)!=='string'||(referrer||referee)===row.proId)issues.push('referral_link_missing_or_invalid');
   else{
    const counterpart=referrer?{proId:referrer,'meta.referredProId':row.proId}:{proId:referee,'meta.referrerProId':row.proId};
    const matches=await D.collection('credits_transactions').find({type:'referral_bonus',...counterpart},{projection:{amount:1}}).limit(2).toArray();
    if(matches.length!==1||!Number.isSafeInteger(matches[0].amount)||matches[0].amount<=0)issues.push('counterpart_missing_or_ambiguous');
    issues.push('historical_award_policy_requires_review');
   }
  }else throw Error('Unsupported category');
  output.push({...row,reviewIssues:issues,reviewStatus:issues.length?'review_required':'linked_records_present'});
 }
 return output;
}
