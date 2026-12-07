/** Read-only bounded accounting review. No historical mutations. */
function uniqueIndexEvidence(indexes, fields) {
 const matches = indexes.filter(index => index.unique && Object.keys(index.key).length === fields.length &&
  fields.every(field => [1, -1].includes(index.key[field])));
 const unrestricted = matches.some(index => !index.sparse && !index.partialFilterExpression);
 return {
  unique: matches.length > 0,
  uniqueIndexScope: unrestricted ? 'all_documents' : matches.length ? 'restricted' : 'none'
 };
}

export async function financialDiscrepancies(D,limit=50){
 const findings=[];
 const bounded=Math.max(1,Math.min(100,limit));
 const groups=[
 ['payment_transactions','sessionId'],['payment_transactions','id'],['credits_transactions','id'],
 ['pro_profiles','id'],['pro_profiles','userId'],['coupons','code'],['refund_decisions','id'],
 ['admin_credit_adjustments','operationId'],['leads','id'],
 ['quotes','id'],['invoices','id'],['estimate_templates','id'],['recurring_invoices','id']
 ];
 const indexReview=[];
 for(const [collection,field] of groups){
  const c=D.collection(collection);
  const duplicates=await c.aggregate([{$match:{[field]:{$type:'string',$ne:''}}},{$group:{_id:'$'+field,count:{$sum:1}}},{$match:{count:{$gt:1}}},{$sort:{count:-1,_id:1}},{$limit:bounded+1}],{maxTimeMS:5000}).toArray();
  const indexes=await c.listIndexes().toArray().catch(e=>{if(e.code===26)return [];throw e;});
  indexReview.push({collection,field,...uniqueIndexEvidence(indexes,[field]),duplicateGroups:Math.min(duplicates.length,bounded),truncated:duplicates.length>bounded});
  for(const r of duplicates.slice(0,bounded))findings.push({kind:'duplicate_identity',collection,field,record:r._id,count:r.count});
 }
 const reversalCollection=D.collection('payment_reversal_events');
 const modeDuplicates=await reversalCollection.aggregate([{$match:{eventId:{$type:'string',$ne:''},liveMode:{$type:'bool'}}},{$group:{_id:{liveMode:'$liveMode',eventId:'$eventId'},count:{$sum:1}}},{$match:{count:{$gt:1}}},{$sort:{count:-1,'_id.liveMode':1,'_id.eventId':1}},{$limit:bounded+1}],{maxTimeMS:5000}).toArray();
 const reversalIndexes=await reversalCollection.listIndexes().toArray().catch(e=>{if(e.code===26)return [];throw e;});
 indexReview.push({collection:'payment_reversal_events',field:'liveMode,eventId',...uniqueIndexEvidence(reversalIndexes,['liveMode','eventId']),duplicateGroups:Math.min(modeDuplicates.length,bounded),truncated:modeDuplicates.length>bounded});
 for(const r of modeDuplicates.slice(0,bounded))findings.push({kind:'duplicate_identity',collection:'payment_reversal_events',field:'liveMode,eventId',record:(r._id.liveMode?'live:':'test:')+r._id.eventId,count:r.count});
 const checks=[
 ['payment_transactions',{fulfillmentVersion:1,fulfillmentState:'completed'},'payment'],
 ['refund_claims',{state:'completed'},'refund'],
 ['referral_redemptions',{state:'completed'},'referral'],
 ['admin_credit_adjustments',{state:{$in:['completed','rejected']}},'adjustment'],
 ['lead_purchase_claims',{state:'completed'},'leadPurchase']
 ];
 const {createHash}=await import('node:crypto');
 const coverage=[];
 for(const [collection,filter,kind] of checks){
  const rows=await D.collection(collection).find(filter).sort({_id:1}).limit(bounded+1).toArray();
  coverage.push({collection,scanned:Math.min(rows.length,bounded),truncated:rows.length>bounded});
  for(const r of rows.slice(0,bounded)){
   let expected=[];
   async function markerEvidence(documentId,proId,userId,field,amount,state){
    const finding={collection,record:String(r._id),proId,marker:field};
    if(documentId==null){findings.push({...finding,kind:'unbound_accounting_recipient'});return;}
    const profile=await D.collection('pro_profiles').findOne({_id:documentId,id:proId,userId},{projection:{[field+'.'+r._id]:1}});
    const marker=profile?.[field]?.[r._id];
    if(!profile)findings.push({...finding,kind:'missing_accounting_recipient'});
    else if(state ? marker?.amount!==amount||marker?.state!==state : marker!==amount)
     findings.push({...finding,kind:'missing_or_conflicting_accounting_marker'});
   }
   if(kind==='payment' && (typeof r.sessionId !== 'string' || !r.sessionId.trim())){
    findings.push({kind:'missing_payment_session',collection,record:String(r._id),proId:r.proId});
    continue;
   }
   if(kind==='payment'){
    const k=createHash('sha256').update(r.sessionId).digest('hex');
    if (r.grantProfileDocumentId == null) {
     findings.push({kind:'unbound_payment_recipient',collection,record:String(r._id),proId:r.proId});
    } else {
     const owner = {_id:r.grantProfileDocumentId, id:r.proId, userId:r.userId};
     const projection = {[`paymentGrants.${k}`]:1, [`couponGrants.${k}`]:1};
     const profile = await D.collection('pro_profiles').findOne(owner, {projection});
     const finding = {collection, record:String(r._id), proId:r.proId};
     if (!profile) {
      findings.push({...finding, kind:'missing_payment_recipient'});
     } else {
      if (!Number.isSafeInteger(r.credits) || profile.paymentGrants?.[k] !== r.credits)
       findings.push({...finding, kind:'conflicting_payment_grant'});
      if (r.couponBonus > 0 && profile.couponGrants?.[k] !== r.couponBonus)
       findings.push({...finding, kind:'conflicting_coupon_grant'});
     }
    }
    expected=[['stripe:'+k+':purchase',r.proId,r.credits]];
    if(r.couponBonus>0)expected.push(['stripe:'+k+':coupon',r.proId,r.couponBonus]);
   }else if(kind==='refund'&&r.amount>0){
    expected=[['refund:'+r._id,r.proId,r.amount]];
    await markerEvidence(r.profileRecordId,r.proId,r.userId,'refundGrants',r.amount);
   }else if(kind==='referral'){
    expected=[['referral:'+r._id+':referee',r.profileId,r.refereeBonus],['referral:'+r._id+':referrer',r.referrerId,r.referrerBonus]];
    await markerEvidence(r.profileRecordId,r.profileId,r.userId,'referralGrants',r.refereeBonus);
    await markerEvidence(r.referrerRecordId,r.referrerId,r.referrerUserId,'referralGrants',r.referrerBonus);
   }else if(kind==='adjustment'){
    if(r.state==='completed')expected=[['admin-adjust:'+r._id,r.proId,r.amount]];
    await markerEvidence(r.profileRecordId,r.proId,r.userId,'adminAdjustmentGrants',r.amount,r.state==='rejected'?'rejected':'accepted');
   }
   else if(kind==='leadPurchase'){
    expected=[['lead-purchase:'+r._id,r.proId,-r.cost]];if(r.bonus>0)expected.push(['lead-purchase:'+r._id+':bonus',r.proId,r.bonus]);
    const lead=await D.collection('leads').findOne({_id:r.leadRecordId,id:r.leadId});
    const profile=await D.collection('pro_profiles').findOne({_id:r.profileRecordId,id:r.proId,userId:r.userId});
    const slot=lead?.leadPurchaseSlots?.[r._id],mark=profile?.leadPurchaseGrants?.[r.attempt];
    if(!lead?.revealedBy?.includes(r.proId)||slot?.state!=='committed'||slot?.attempt!==r.attempt)findings.push({kind:'missing_contact_entitlement',collection,record:String(r._id),proId:r.proId});
    if(mark?.state!=='accepted'||mark?.claimId!==r._id||mark?.cost!==r.cost||mark?.bonus!==r.bonus)findings.push({kind:'missing_or_conflicting_debit_marker',collection,record:String(r._id),proId:r.proId});
   }
   for(const [id,proId,amount] of expected){
    const tx=await D.collection('credits_transactions').findOne({_id:id},{projection:{proId:1,amount:1}});
    if(!tx||tx.proId!==proId||tx.amount!==amount)findings.push({kind:tx?'conflicting_ledger':'missing_ledger',collection,record:String(r._id),expectedId:id,proId,amount});
   }
  }
 }
 // Review the opposite direction too: a durable ledger receipt without a
 // corresponding claim is not evidence that a new debit/grant is safe.
 const receipts=await D.collection('credits_transactions').find({_id:{$regex:/^(stripe:|refund:|referral:|admin-adjust:|lead-purchase:)/}}).sort({_id:1}).limit(bounded+1).toArray();
 coverage.push({collection:'credits_transactions',direction:'receipt_to_claim',scanned:Math.min(receipts.length,bounded),truncated:receipts.length>bounded});
 for(const tx of receipts.slice(0,bounded)){
  if(typeof tx._id!=='string')continue;
  let source,expectedPro,expectedAmount,valid=true,claim;
  const id=tx._id;
  if(/^stripe:[a-f0-9]{64}:(purchase|coupon)$/.test(id)){
   source='payment_transactions';
   const coupon=id.endsWith(':coupon'),sid=coupon?tx.paymentSessionId:tx.stripeSessionId;
   if(typeof sid==='string'&&sid.trim()){
    const key=createHash('sha256').update(sid).digest('hex');
    valid=id==='stripe:'+key+(coupon?':coupon':':purchase');
    claim=await D.collection(source).findOne({sessionId:sid});
    if(claim&&await D.collection(source).findOne({sessionId:sid,_id:{$ne:claim._id}},{projection:{_id:1}}))valid=false;
   }
   expectedPro=claim?.proId;expectedAmount=coupon?(claim?.couponBonus??claim?.couponSnapshot?.bonus):claim?.credits;
   if(claim?.paymentStatus!=='paid')valid=false;
  }else if(id.startsWith('refund:')){
   source='refund_claims';claim=await D.collection(source).findOne({_id:id.slice(7)});
   expectedPro=claim?.proId;expectedAmount=claim?.amount;
  }else if(/^referral:.+:(referee|referrer)$/.test(id)){
   const referrer=id.endsWith(':referrer'),suffix=referrer?':referrer':':referee';
   source='referral_redemptions';claim=await D.collection(source).findOne({_id:id.slice(9,-suffix.length)});
   expectedPro=referrer?claim?.referrerId:claim?.profileId;expectedAmount=referrer?claim?.referrerBonus:claim?.refereeBonus;
  }else if(id.startsWith('admin-adjust:')){
   source='admin_credit_adjustments';claim=await D.collection(source).findOne({_id:id.slice(13)});
   expectedPro=claim?.proId;expectedAmount=claim?.amount;if(claim?.state==='rejected')valid=false;
  }else if(id.startsWith('lead-purchase:')){
   const bonus=id.endsWith(':bonus');source='lead_purchase_claims';claim=await D.collection(source).findOne({_id:id.slice(14,bonus?-6:undefined)});
   expectedPro=claim?.proId;expectedAmount=bonus?claim?.bonus: -claim?.cost;
  }else continue;
  const finding={collection:'credits_transactions',record:id,source,proId:tx.proId};
  if(!claim)findings.push({...finding,kind:'orphan_financial_receipt'});
  else if(!valid||!Number.isSafeInteger(expectedAmount)||tx.proId!==expectedPro||tx.amount!==expectedAmount)
   findings.push({...finding,kind:'conflicting_financial_receipt'});
 }
 const deliveries=await D.collection('document_deliveries').find({state:{$in:['calling','accepted']}}).sort({_id:1}).limit(bounded+1).toArray();
 coverage.push({collection:'document_deliveries',scanned:Math.min(deliveries.length,bounded),truncated:deliveries.length>bounded});
 for(const r of deliveries.slice(0,bounded)){
  const finding={collection:'document_deliveries',record:String(r._id),proId:r.proId};
  if(r.state==='calling'){
   // Avoid flagging ordinary in-flight calls until they are older than five minutes.
   if(!(r.createdAt instanceof Date)||Date.now()-+(r.updatedAt??r.createdAt)>300000)findings.push({...finding,kind:'uncertain_document_delivery'});
  }else if(!['quotes','invoices'].includes(r.kind)||!await D.collection(r.kind).findOne({_id:r.documentId,id:r.logicalId,proId:r.proId,'history.id':r._id},{projection:{_id:1}})){
   findings.push({...finding,kind:'accepted_delivery_missing_history'});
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
   if(typeof row.sessionId !== 'string' || !row.sessionId.trim()){
    issues.push('missing_provider_session');
   }else{
    const otherPayment = await D.collection('payment_transactions').findOne(
     {sessionId:row.sessionId, _id:{$ne:row._id}},
     {projection:{_id:1}}
    );
    if(otherPayment)issues.push('duplicate_provider_session');
   }
   if(!Number.isSafeInteger(row.credits)||row.credits<=0)issues.push('invalid_credit_quantity');
   issues.push('external_provider_evidence_required');
  }else if(kind==='refund'){
   if(!Number.isSafeInteger(row.amount)||row.amount<=0)issues.push('invalid_refund_amount');
   if(typeof row.refundDecisionId === 'string' && row.refundDecisionId.trim()){
    const otherRefund = await D.collection('credits_transactions').findOne(
     {type:'refund', refundDecisionId:row.refundDecisionId, _id:{$ne:row._id}},
     {projection:{_id:1}}
    );
    if(otherRefund)issues.push('shared_refund_decision');
   }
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
    const linkField = referrer ? 'meta.referrerProId' : 'meta.referredProId';
    const relatedAward = await D.collection('credits_transactions').findOne(
     {_id:{$ne:row._id}, type:'referral_bonus', proId:row.proId, [linkField]:referrer || referee},
     {projection:{_id:1}}
    );
    if(relatedAward)issues.push('multiple_awards_for_referral_role');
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

/** Bidirectional historical lead reconciliation: read-only pages, no contact PII. */
export async function historicalLeadPage(D,kind,{after=null,limit=100}={}){
 if(!['leadDebit','leadAccess'].includes(kind)||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Invalid lead review');
 const debit=kind==='leadDebit',collection=debit?'credits_transactions':'leads';
 const filter=debit?{type:{$in:['reveal','auto_reveal']},purchaseAttempt:{$exists:false}}:{'revealedBy.0':{$exists:true}};
 const cursorFilter={$expr:{$gt:['$_id',{$literal:after}]}};
 const query=after===null?filter:{$and:[filter,cursorFilter]};
 const projection=debit?{id:1,leadId:1,proId:1,amount:1,type:1,createdAt:1}:{id:1,revealedBy:1,leadPurchaseSlots:1,createdAt:1};
 const docs=await D.collection(collection).find(query,{projection}).sort({_id:1}).limit(limit+1).toArray();
 const rows=[];
 for(const d of docs.slice(0,limit)){
  if(debit){
   const issues=[];
   const valid=x=>typeof x==='string'&&x.length>0;
   if(!valid(d.leadId)||!valid(d.proId))issues.push('missing_purchase_identity');
   else{
    const leads=await D.collection('leads').find({id:d.leadId},{projection:{revealedBy:1}}).limit(2).toArray();
    if(leads.length!==1||!leads[0].revealedBy?.includes(d.proId))issues.push('debit_without_contact_entitlement');
    const profiles=await D.collection('pro_profiles').find({id:d.proId},{projection:{_id:1}}).limit(2).toArray();
    if(profiles.length!==1)issues.push('missing_or_ambiguous_account');
    const matches=await D.collection('credits_transactions').find({leadId:d.leadId,proId:d.proId,type:{$in:['reveal','auto_reveal']}},{projection:{_id:1}}).limit(2).toArray();
    if(matches.length!==1)issues.push('duplicate_or_missing_purchase_record');
   }
   if(!Number.isSafeInteger(d.amount)||d.amount>=0)issues.push('invalid_historical_debit');
   rows.push({...d,reviewIssues:issues,reviewStatus:issues.length?'review_required':'linked_records_present'});
  }else{
   const buyers=Array.isArray(d.revealedBy)?d.revealedBy:[],issues=[];
   if(buyers.length>5)issues.push('historical_capacity_exceeded');
   if(new Set(buyers).size!==buyers.length)issues.push('duplicate_contact_entitlement');
   if(buyers.some(x=>typeof x!=='string'||!x))issues.push('invalid_contact_entitlement');
   const entitlements=[];
   // Historical corrupt arrays may be large; expose the bound explicitly.
   for(const proId of [...new Set(buyers)].filter(x=>typeof x==='string'&&x).slice(0,100)){
    const matches=await D.collection('credits_transactions').find({leadId:d.id,proId,type:{$in:['reveal','auto_reveal']}},{projection:{amount:1,purchaseAttempt:1}}).limit(2).toArray();
    const problems=[];
    if(matches.length!==1)problems.push('contact_without_unique_debit');
    else if(!Number.isSafeInteger(matches[0].amount)||matches[0].amount>=0)problems.push('invalid_purchase_debit');
    if(problems.length)entitlements.push({proId,reviewIssues:problems});
   }
   if(buyers.length>100)issues.push('entitlement_scan_truncated');
   rows.push({_id:d._id,leadId:d.id,buyerCount:buyers.length,createdAt:d.createdAt,reviewIssues:issues,entitlementExceptions:entitlements,reviewStatus:issues.length||entitlements.length?'review_required':'linked_records_present'});
  }
 }
 return {rows,hasMore:docs.length>limit,next:docs.length>limit?docs[limit-1]._id:null};
}


// Read-only wallet variance candidates. Logical legacy transactions can explain
// a discrepancy, but are never certified or silently bound to a current owner.
export async function historicalWalletPage(D,{after=null,limit=50,ledgerLimit=1000}={}){
 if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(ledgerLimit)||ledgerLimit<1||ledgerLimit>1000)throw Error('Invalid wallet review bounds');
 const query=after===null?{}:{$expr:{$gt:['$_id',{$literal:after}]}};
 const profiles=D.collection('pro_profiles'),docs=await profiles.find(query,{projection:{id:1,userId:1,credits:1}}).sort({_id:1}).limit(limit+1).toArray();
 const rows=[];
 for(const p of docs.slice(0,limit)){
  const issues=[],row={_id:p._id,proId:typeof p.id==='string'?p.id:null,storedCredits:Number.isSafeInteger(p.credits)?p.credits:null,ledgerRows:null,ledgerNet:null,unexplainedVariance:null,unboundRows:null,reviewIssues:issues};
  if(row.storedCredits===null||row.storedCredits<0)issues.push('invalid_stored_credits');
  if(typeof p.id!=='string'||!p.id||typeof p.userId!=='string'||!p.userId)issues.push('missing_profile_identity');
  else{
   const duplicate=await profiles.findOne({_id:{$ne:p._id},$or:[{id:p.id},{userId:p.userId},{id:p.userId},{userId:p.id}]},{projection:{_id:1}});
   const accounts=await D.collection('users').find({id:p.userId},{projection:{_id:1,role:1}}).limit(2).toArray();
   if(duplicate||accounts.length!==1||accounts[0].role!=='pro')issues.push('ambiguous_or_missing_account');
  }
  if(!issues.includes('missing_profile_identity')&&!issues.includes('ambiguous_or_missing_account')){
   const tx=await D.collection('credits_transactions').find({proId:p.id},{projection:{id:1,amount:1,userId:1,profileRecordId:1,profileDocumentId:1}}).sort({_id:1}).limit(ledgerLimit+1).toArray();
   row.ledgerRows=Math.min(tx.length,ledgerLimit);row.unboundRows=0;
   if(tx.length>ledgerLimit)issues.push('ledger_scan_truncated');
   const seen=new Set();let net=0,valid=true;
   for(const t of tx.slice(0,ledgerLimit)){
    if(typeof t.id!=='string'||!t.id||seen.has(t.id)){issues.push('missing_or_duplicate_ledger_identity');valid=false;}else seen.add(t.id);
    if(!Number.isSafeInteger(t.amount)||!Number.isSafeInteger(net+t.amount)){issues.push('invalid_ledger_amount');valid=false;}else net+=t.amount;
    const bindings=[t.profileRecordId,t.profileDocumentId].filter(v=>v!=null);
    if(!bindings.length||t.userId==null)row.unboundRows++;
    // Every recorded identity must agree; never mask a second contradictory binding.
    if(bindings.some(binding=>String(binding)!==String(p._id))||(t.userId!=null&&t.userId!==p.userId)){issues.push('conflicting_ledger_owner');valid=false;}
   }
   if(row.unboundRows)issues.push('historical_recipient_evidence_required');
   if(valid&&tx.length<=ledgerLimit){
    row.ledgerNet=net;
    if(row.storedCredits!==null&&Number.isSafeInteger(row.storedCredits-net)){
     row.unexplainedVariance=row.storedCredits-net;
     if(row.unexplainedVariance!==0)issues.push('balance_variance');
    }
   }
  }
  row.reviewIssues=[...new Set(issues)];row.reviewStatus='review_required';
  rows.push(row);
 }
 return {rows,hasMore:docs.length>limit,next:docs.length>limit?docs[limit-1]._id:null};
}
