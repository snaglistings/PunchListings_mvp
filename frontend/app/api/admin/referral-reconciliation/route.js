import {financialDiscrepancies,historicalPage,encodeHistoricalCursor,decodeHistoricalCursor,historicalEvidence,historicalLeadPage,historicalWalletPage} from '@/lib/financial-discrepancies.mjs';
import {getDb} from '@/lib/mongodb';
import {requireAdmin} from '@/lib/rbac';
export const dynamic='force-dynamic';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(req){
 try{
  const D=await getDb();
  if(!await requireAdmin(req,D))return reply({error:'forbidden'},403);
  const params=new URL(req.url).searchParams;
  if(params.has('historical')){
   const kind=params.get('historical'),size=Number(params.get('limit')||100);
   if(!['payment','referral','refund','leadDebit','leadAccess','wallet'].includes(kind)||!Number.isSafeInteger(size)||size<1||size>100)return reply({error:'Invalid historical export request'},400);
   let after;try{after=await decodeHistoricalCursor(params.get('after'));}catch{return reply({error:'Invalid historical cursor'},400);}
   const leadReview=['leadDebit','leadAccess'].includes(kind);
   const page=kind==='wallet'?await historicalWalletPage(D,{after,limit:size}):leadReview?await historicalLeadPage(D,kind,{after,limit:size}):await historicalPage(D,kind,{after,limit:size});
   const next=encodeHistoricalCursor(page.next);
   const nextParams=new URLSearchParams({historical:kind,limit:String(size)});
   if(next!==null)nextParams.set('after',next);
   const rows=leadReview||kind==='wallet'?page.rows:await historicalEvidence(D,kind,page.rows);
   return reply({kind,rows,hasMore:page.hasMore,next, nextUrl:next===null?null:'/api/admin/referral-reconciliation?'+nextParams.toString(),notice:'Read-only historical candidates; not a consistent point-in-time snapshot or certified balances.'});
  }
  const claims=D.collection('referral_redemptions');
  const raw=Number(new URL(req.url).searchParams.get('limit')||50);
  const limit=Number.isSafeInteger(raw)?Math.max(1,Math.min(100,raw)):50;
  const [pending,completed,rows,legacy]=await Promise.all([
   claims.countDocuments({state:'pending'}),claims.countDocuments({state:'completed'}),
   claims.find({state:'pending'},{projection:{_id:0,profileId:1,referrerId:1,state:1,attempts:1,createdAt:1,nextAttemptAt:1,referrerBonus:1,refereeBonus:1}}).sort({createdAt:1}).limit(limit).toArray(),
   D.collection('credits_transactions').find({type:'referral_bonus',_id:{$not:/^referral:/}},{projection:{_id:0,id:1,proId:1,amount:1,createdAt:1,'meta.referredProId':1,'meta.referrerProId':1}}).sort({createdAt:-1}).limit(limit).toArray()
  ]);
  const payments=D.collection('payment_transactions'),refunds=D.collection('refund_claims');
  const [paymentPending,paymentCompleted,paymentRows,legacyPayments,refundPending,refundCompleted,refundRows,legacyRefunds]=await Promise.all([
   payments.countDocuments({fulfillmentVersion:1,fulfillmentState:'pending'}),
   payments.countDocuments({fulfillmentVersion:1,fulfillmentState:'completed'}),
   payments.find({fulfillmentVersion:1,fulfillmentState:'pending'},{projection:{_id:0,id:1,proId:1,credits:1,attempts:1,nextAttemptAt:1,verifiedAt:1}}).sort({verifiedAt:1}).limit(limit).toArray(),
   payments.find({fulfillmentVersion:{$ne:1},paymentStatus:'paid'},{projection:{_id:0,id:1,proId:1,credits:1,amount:1,createdAt:1}}).sort({createdAt:-1}).limit(limit).toArray(),
   refunds.countDocuments({state:'pending'}),refunds.countDocuments({state:'completed'}),
   refunds.find({state:'pending'},{projection:{_id:0,decisionId:1,proId:1,amount:1,attempts:1,nextAttemptAt:1}}).sort({createdAt:1}).limit(limit).toArray(),
   D.collection('credits_transactions').find({type:'refund',_id:{$not:/^refund:/}},{projection:{_id:0,id:1,proId:1,amount:1,createdAt:1}}).sort({createdAt:-1}).limit(limit).toArray()
  ]);
  const reservationFilter={fulfillmentVersion:1,'couponSnapshot.reservationKey':{$exists:true},reservationReleased:{$ne:true},$or:[{status:{$in:['preparing','creating_session']},createdAt:{$lt:new Date(Date.now()-600000)}},{reservationError:'reconciliation_required'},{paymentStatus:'expired'}]};
  const [reservationPending,reservationRows]=await Promise.all([
   payments.countDocuments(reservationFilter),
   payments.find(reservationFilter,{projection:{_id:0,id:1,proId:1,status:1,paymentStatus:1,couponCode:1,reservationError:1,reservationNextCheckAt:1,createdAt:1,'couponSnapshot.bonus':1}}).sort({createdAt:1}).limit(limit).toArray()
  ]);
  const adjustments=D.collection('admin_credit_adjustments'),reversals=D.collection('payment_reversal_events');
  const [adjustmentPending,adjustmentRows,reversalPending,reversalRows]=await Promise.all([
   adjustments.countDocuments({state:'pending'}),
   adjustments.find({state:'pending'},{projection:{_id:0,operationId:1,proId:1,amount:1,type:1,state:1,createdAt:1,lastError:1}}).sort({createdAt:1}).limit(limit).toArray(),
   reversals.countDocuments({state:'review_required'}),
   reversals.find({state:'review_required'},{projection:{_id:0,eventId:1,objectId:1,sessionId:1,proId:1,amountCents:1,currency:1,kind:1,providerStatus:1,settlementPolicyVersion:1,settlementCheckedAt:1,settlementError:1,settlementNextAt:1,liveMode:1,createdAt:1}}).sort({createdAt:-1}).limit(limit).toArray()
  ]);
  // Distinguish processing status from review-only evidence; do not sum
  // provider event amounts or imply that a checked event is financially closed.
  const decisions=D.collection('refund_decisions');
  const blockedFilter={status:'fulfillment_pending',recoveryError:{$exists:true}};
  const [blockedRefundCount,blockedRefundRows,rejectedAdjustmentCount,rejectedAdjustmentRows,reversalUnchecked,reversalChecked,reversalHistorical]=await Promise.all([
   decisions.countDocuments(blockedFilter),
   decisions.find(blockedFilter,{projection:{_id:0,id:1,leadId:1,proId:1,decision:1,refundCredits:1,recoveryError:1,recoveryNextAt:1}}).sort({createdAt:1}).limit(limit).toArray(),
   adjustments.countDocuments({state:'rejected'}),
   adjustments.find({state:'rejected'},{projection:{_id:0,operationId:1,proId:1,amount:1,rejectionReason:1,completedAt:1}}).sort({completedAt:-1}).limit(limit).toArray(),
   reversals.countDocuments({settlementPolicyVersion:1,settlementCheckedAt:{$exists:false}}),
   reversals.countDocuments({settlementPolicyVersion:1,settlementCheckedAt:{$exists:true}}),
   reversals.countDocuments({settlementPolicyVersion:{$ne:1}})
  ]);
  const settlementRows=await D.collection('pro_profiles').aggregate([
   {$match:{reversalSettlements:{$type:'object'}}},{$project:{_id:0,proId:'$id',settlements:{$objectToArray:'$reversalSettlements'}}},{$unwind:'$settlements'},
   {$match:{$or:[{'settlements.v.liability':{$gt:0}},{'settlements.v.overlapReview':true}]}},
   {$limit:limit},{$project:{proId:1,settlementKey:'$settlements.k',target:'$settlements.v.target',deducted:'$settlements.v.deducted',liability:'$settlements.v.liability',overlapReview:'$settlements.v.overlapReview',refundedCents:'$settlements.v.refundedCents',lostDisputeCents:'$settlements.v.lostDisputeCents'}}
  ]).toArray();
  const purchaseClaims=D.collection('lead_purchase_claims');
  const [purchasePending,purchaseCompleted,purchaseRows]=await Promise.all([
   purchaseClaims.countDocuments({state:'pending'}),purchaseClaims.countDocuments({state:'completed'}),
   purchaseClaims.find({state:'pending'},{projection:{_id:0,leadId:1,proId:1,cost:1,bonus:1,mode:1,createdAt:1,lastError:1,nextAttemptAt:1}}).sort({createdAt:1}).limit(limit).toArray()
  ]);
  const discrepancies=await financialDiscrepancies(D,limit);
  const reviewHistory=await D.collection('financial_review_runs').find({},{projection:{_id:0,id:1,actorId:1,createdAt:1,findingsDetected:1,coverage:1}}).sort({createdAt:-1}).limit(20).toArray();
  return reply({leadPurchases:{pending:purchasePending,completed:purchaseCompleted,rows:purchaseRows},reviewHistory,discrepancies,settlementExceptions: settlementRows,adjustments:{pending:adjustmentPending,rows:adjustmentRows,rejected:rejectedAdjustmentCount,rejectedRows:rejectedAdjustmentRows},reversals:{pending:reversalPending,rows:reversalRows,unchecked:reversalUnchecked,checked:reversalChecked,historical:reversalHistorical},reservations:{pending:reservationPending,rows:reservationRows},payments:{pending:paymentPending,completed:paymentCompleted,rows:paymentRows,legacy:legacyPayments},refunds:{pending:refundPending,completed:refundCompleted,rows:refundRows,legacy:legacyRefunds,blocked:blockedRefundCount,blockedRows:blockedRefundRows},pending,completed,rows,legacyReviewCandidates:legacy,legacyNotice:'Candidates only; historical balances require independent evidence. No credits changed.',limit});
 }catch{return reply({error:'Referral reporting unavailable'},503);}
}

// Explicit admin action only; GET remains read-only. No source financial records are modified.
export async function POST(req){
 try{
  const D=await getDb(),actor=await requireAdmin(req,D);
  if(!actor)return reply({error:'forbidden'},403);
  const body=await req.json().catch(()=>null);
  if(body?.action!=='snapshot'||typeof body.operationId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.operationId))return reply({error:'invalid action or operation identifier'},400);
  const id=body.operationId.toLowerCase(),runs=D.collection('financial_review_runs');
  let saved=await runs.findOne({_id:id});
  if(!saved){
   const report=await financialDiscrepancies(D,100);
   try{await runs.updateOne({_id:id},{$setOnInsert:{id,actorId:actor.id,createdAt:new Date(),version:1,...report}},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
   saved=await runs.findOne({_id:id});
  }
  if(!saved||saved.actorId!==actor.id)return reply({error:'Conflicting review identifier'},409);
  return reply({ok:true,id});
 }catch{return reply({error:'Review snapshot unavailable'},503);}
}
