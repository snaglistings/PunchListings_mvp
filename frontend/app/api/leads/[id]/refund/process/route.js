/** Authorized guarantee processing using the same durable claim as automatic recovery. */
import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {evaluateRefund} from '@/lib/guarantee';
import {claimRefund,refundKey,refundBasis} from '@/lib/refund-ledger.mjs';
export async function POST(req,{params}){
 try{
  const {id}=await params,D=await db(),actor=await getUserFromRequest(req,D);
  if(!actor)return json({error:'unauthorized'},401);
  const body=await req.json().catch(()=>null);
  if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'invalid request'},400);
  const admin=['admin','subAdmin'].includes(actor.role);
  if(!admin&&actor.role!=='pro')return json({error:'forbidden'},403);
  const own=actor.role==='pro'?await D.collection('pro_profiles').findOne({userId:actor.id}):null;
  const proId=body.proId??own?.id;
  if(typeof proId!=='string'||!proId||proId.length>128)return json({error:'invalid proId'},400);
  if(!admin&&own?.id!==proId)return json({error:'forbidden'},403);
  // Manual overrides must use the dedicated authorized admin review endpoint.
  if(body.adminOverride!==undefined)return json({error:'Use administrator guarantee review for overrides'},403);
  const decisions=D.collection('refund_decisions');
  const existing=await decisions.findOne({leadId:id,proId,status:{$in:['applied','denied','pending_review']}});
  if(existing)return json({ok:true,alreadyProcessed:true,decision:existing.decision,refundCredits:existing.refundCredits,status:existing.status});
  const lead=await D.collection('leads').findOne({id});
  if(!lead)return json({error:'lead not found'},404);
  if(!(lead.revealedBy||[]).includes(proId))return json({error:'forbidden'},403);
  const score=await D.collection('lead_scores').findOne({leadId:id});
  if(score?.leadType!=='guaranteed')return json({error:'only guaranteed leads support refunds'},422);
  const reveals=await D.collection('credits_transactions').find({leadId:id,proId,type:{$in:['reveal','auto_reveal']}}).limit(2).toArray();
  if(reveals.length!==1||!Number.isSafeInteger(reveals[0].amount)||reveals[0].amount>=0)return json({error:'purchase evidence requires review'},409);
  const reveal=reveals[0],events=await D.collection('lead_engagement_logs').find({leadId:id,proId}).sort({timestamp:1}).toArray();
  if(reveal.purchaseAttempt&&!reveal.revealedAt)return json({error:'Purchase completion pending reconciliation'},409);
  const flag=await D.collection('guarantee_flags').findOne({targetId:proId,targetType:'pro'});
  let basis;try{basis=await refundBasis(D,id,proId);}catch{return json({error:'Purchase accounting requires review'},409);}
  const dec=evaluateRefund({proId,leadId:id,revealedAt:reveal.revealedAt??reveal.createdAt,creditCost:basis.cost},events,lead,flag);
  if(!dec.readyToProcess)return json({ok:false,readyAt:dec.eligibleAt.toISOString(),message:'Evaluation window not yet passed'});
  const key='refund:'+refundKey(id,proId);
  try{await decisions.updateOne({_id:key},{$setOnInsert:{id:key,leadId:id,proId,decision:dec.decision,refundCredits:dec.refundCredits,reason:dec.reason,factors:dec.factors,status:dec.decision==='manual_review'?'pending_review':'fulfillment_pending',createdAt:new Date()}},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
  const doc=await decisions.findOne({_id:key});
  if(doc.status==='fulfillment_pending')await claimRefund(D,doc,{decision:doc.decision,amount:doc.refundCredits,reason:doc.reason});
  if(doc.status==='pending_review')await D.collection('notifications').updateOne({_id:key+':review'},{$setOnInsert:{id:key+':review',userId:'ADMIN_BROADCAST',type:'guarantee_review',title:'Guarantee refund needs review',body:'A guarantee refund requires review.',link:'/admin/dashboard?tab=guarantees',read:false,createdAt:new Date()}},{upsert:true});
  const result=await decisions.findOne({_id:key});
  return json({ok:true,decision:result.decision,refundCredits:result.refundCredits,reason:result.reason,status:result.status});
 }catch{return json({error:'Refund processing unavailable; retry the same request'},503);}
}
