import {verifiedGuestEmail} from './guest-lead-verification.mjs';
import {claimRefund,refundKey,refundBasis} from '@/lib/refund-ledger.mjs';
import { isBuildPhase } from './build-safety.mjs';
/**
 * lib/queue-bootstrap.js
 *
 * Runtime-only: registers the in-process workers for the mock queues.
 * Called from server instrumentation — Next.js caches modules per-process so
 * registration happens exactly once per server instance.
 */
import { registerWorker } from '@/lib/queue';
import { deliver } from '@/lib/push-server';
import { evaluateRefund } from '@/lib/guarantee';
import { computeProAbuseScore, computeClientAbuseScore } from '@/lib/guarantee';
import { getDb } from '@/lib/mongodb';
import { v4 as uuidv4 } from 'uuid';

let booted = false;

export function bootQueueWorkers() {
  if (isBuildPhase() || booted) return;
  booted = true;

  // ── Existing workers ─────────────────────────────────────────────────────
  registerWorker('push:dispatch', async (job) => { return deliver(job.data); });
  registerWorker('sms:dispatch',  async (job) => { return { provider: 'mock', sent: true, ...job.data }; });
  registerWorker('email:dispatch',async (job) => { return { provider: 'mock', sent: true, ...job.data }; });

  // ── guarantee:evaluate — runs for a single {leadId, proId} pair ──────────
  registerWorker('guarantee:evaluate',async job=>evaluateGuaranteePurchase(await getDb(),job.data));

  // ── guarantee:abuse-check — runs for a pro or client ─────────────────────
  registerWorker('guarantee:abuse-check', async (job) => {
    const { proId, clientId } = job.data;
    const D = await getDb();

    if (proId) {
      const thirtyAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const allRefunds = await D.collection('refund_decisions').find({ proId, createdAt: { $gte: thirtyAgo } }).toArray();
      const engagements = await D.collection('lead_engagement_logs').find({ proId }).sort({ timestamp: -1 }).limit(100).toArray();
      const abuseScore = computeProAbuseScore(allRefunds, engagements, allRefunds);
      if (abuseScore >= 30) {
        await D.collection('guarantee_flags').updateOne(
          { targetId: proId, targetType: 'pro' },
          { $set: { targetId: proId, targetType: 'pro', score: abuseScore, flagType: 'abuse', details: `Auto-detected abuse score ${abuseScore}`, updatedAt: new Date() }, $setOnInsert: { id: uuidv4(), createdAt: new Date(), resolvedAt: null } },
          { upsert: true }
        );
      }
      return { proId, abuseScore };
    }

    if (clientId) {
      const recentLeads = await D.collection('leads').find({ clientId }).sort({ createdAt: -1 }).limit(20).toArray();
      const engagements = await D.collection('lead_engagement_logs').find({ leadId: { $in: recentLeads.map(l => l.id) } }).toArray();
      const abuseScore = computeClientAbuseScore(recentLeads, engagements);
      if (abuseScore >= 30) {
        await D.collection('guarantee_flags').updateOne(
          { targetId: clientId, targetType: 'client' },
          { $set: { targetId: clientId, targetType: 'client', score: abuseScore, flagType: 'abuse', updatedAt: new Date() }, $setOnInsert: { id: uuidv4(), createdAt: new Date(), resolvedAt: null } },
          { upsert: true }
        );
      }
      return { clientId, abuseScore };
    }
    return { skipped: true };
  });

  // ── lead:score — triggered after lead creation / verification ────────────
  registerWorker('lead:score', async (job) => {
    const { leadId } = job.data;
    try {
      const D = await getDb();
      // Inline scoring via the same logic in /api/leads/[id]/score
      const lead = await D.collection('leads').findOne({ id: leadId });
      if (!lead||['draft','pending_verification'].includes(lead.status)) return { skipped: true };
      const { computeIntentScore, computeHPS, computeLeadQuality, marketDemandScore, classifyLead, maxBuyersForType } = await import('@/lib/scoring');
      const clientProfile = lead.clientId ? await D.collection('client_profiles').findOne({ userId: lead.clientId }) : null;
      const clientFlag = lead.clientId ? await D.collection('guarantee_flags').findOne({ targetId: lead.clientId, targetType: 'client' }) : null;
      const { intentScore, breakdown } = computeIntentScore(lead, clientProfile, clientFlag?.score ?? 0);
      const verifs = await D.collection('lead_verifications').find({ leadId }).toArray();
      const emailVerified = verifiedGuestEmail(lead)||verifs.some(v => v.type === 'email' && v.verified);
      const phoneVerified = verifs.some(v => v.type === 'phone' && v.verified);
      const thirtyAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const mktCount = await D.collection('leads').countDocuments({ serviceSlug: lead.serviceSlug, createdAt: { $gte: thirtyAgo } });
      const marketConditions = marketDemandScore(mktCount);
      const leadQuality = computeLeadQuality(emailVerified, phoneVerified, intentScore);
      const hps = computeHPS({ leadQuality, userIntent: intentScore, marketConditions });
      const leadType = classifyLead(hps);
      const maxBuyers = maxBuyersForType(leadType);
      const now = new Date();
      await D.collection('lead_scores').updateOne({ leadId }, { $set: { leadId, intentScore, hps, leadType, maxBuyers, leadQuality, marketConditions, breakdown, emailVerified, phoneVerified, updatedAt: now }, $setOnInsert: { id: uuidv4(), createdAt: now } }, { upsert: true });
      await D.collection('leads').updateOne({ id: leadId }, { $set: { intentScore, isGuaranteed: leadType === 'guaranteed', leadType, verifiedEmail: emailVerified, verifiedPhone: phoneVerified } });
      return { leadId, leadType, intentScore, hps };
    } catch (e) { return { error: e.message }; }
  });
}

export async function evaluateGuaranteePurchase(D,{leadId,proId}){

    const lead  = await D.collection('leads').findOne({ id: leadId });
    const score = await D.collection('lead_scores').findOne({ leadId });
    if (!lead || score?.leadType !== 'guaranteed') return { skipped: true };

    // Idempotency guard
    const done = await D.collection('refund_decisions').findOne({ leadId, proId, status: { $in: ['applied', 'denied','pending_review'] } });
    if (done) return { skipped: true, alreadyProcessed: true };

    if(!Array.isArray(lead.revealedBy)||!lead.revealedBy.includes(proId))return {skipped:true,reason:'not purchased'};
    const reveals=await D.collection('credits_transactions').find({leadId,proId,type:{$in:['reveal','auto_reveal']}}).limit(2).toArray();
    if(reveals.length!==1||!Number.isSafeInteger(reveals[0].amount)||reveals[0].amount>=0)return {skipped:true,reason:'ambiguous purchase evidence'};
    const reveal=reveals[0];
    if(reveal.purchaseAttempt&&!reveal.revealedAt)return {deferred:true};

    const events = await D.collection('lead_engagement_logs').find({ leadId, proId }).sort({ timestamp: 1 }).toArray();
    const flag   = await D.collection('guarantee_flags').findOne({ targetId: proId, targetType: 'pro' });
    let basis;try{basis=await refundBasis(D,leadId,proId);}catch{return {deferred:true,reason:'purchase accounting requires review'};}
    const dec    = evaluateRefund({ proId, leadId, revealedAt: reveal.revealedAt??reveal.createdAt, creditCost: basis.cost }, events, lead, flag);

    if (!dec.readyToProcess) return { deferred: true, eligibleAt: dec.eligibleAt };

    const docId='refund:'+refundKey(leadId,proId);
    const decisions=D.collection('refund_decisions');
    const status=dec.decision==='manual_review'?'pending_review':'fulfillment_pending';
    // Deterministic record per lead/pro pair; never overwrite an existing decision.
    try{await decisions.updateOne({_id:docId},{$setOnInsert:{id:docId,leadId,proId,decision:dec.decision,refundCredits:dec.refundCredits,reason:dec.reason,factors:dec.factors,status,createdAt:new Date()}},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
    const doc=await decisions.findOne({_id:docId});
    if(doc.status==='fulfillment_pending')await claimRefund(D,doc,{decision:doc.decision,amount:doc.refundCredits,reason:doc.reason});
    if(doc.status==='pending_review'){
      await D.collection('notifications').updateOne({_id:docId+':review'},{$setOnInsert:{id:docId+':review',userId:'ADMIN_BROADCAST',type:'guarantee_review',title:'Guarantee refund needs review',body:'A guarantee refund requires review.',link:'/admin/dashboard',read:false,createdAt:new Date()}},{upsert:true});
    }
    return { processed: true, decision: dec.decision, refundCredits: dec.refundCredits };
}
