/**
 * GET /api/pro/guarantees — Pro's guarantee summary + eligible refunds
 */
import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import {refundBasis} from '@/lib/refund-ledger.mjs';
import { evaluateRefund } from '@/lib/guarantee';
import {ownedHistoryProfile} from '@/lib/core-integrity.mjs';

export async function GET(req) {
  try {
    const D = await db();
    const user = await getUserFromRequest(req, D);
    if (!user) return json({ error: 'unauthorized' }, 401);

    const { searchParams } = new URL(req.url);
    const requested=searchParams.get('proId')||user.id;
    if(typeof requested!=='string'||!requested||requested.length>128)return json({error:'Invalid profile identifier'},400);
    const profile=await ownedHistoryProfile(D,user,requested);
    if(!profile)return json({error:'not found'},404);
    const proId=profile.id;

    // All guaranteed leads this pro has revealed
    const revealTxns = await D.collection('credits_transactions').find({
      proId, type: { $in: ['reveal', 'auto_reveal'] }
    }).sort({ createdAt: -1 }).limit(50).toArray();

    const results = await Promise.all(revealTxns.map(async txn => {
      const lead  = await D.collection('leads').findOne({ id: txn.leadId });
      if(!lead||!Array.isArray(lead.revealedBy)||!lead.revealedBy.includes(proId)||!Number.isSafeInteger(txn.amount)||txn.amount>=0)return null;
      const score = await D.collection('lead_scores').findOne({ leadId: txn.leadId });
      const events= await D.collection('lead_engagement_logs').find({ leadId: txn.leadId, proId }).toArray();
      const flag  = await D.collection('guarantee_flags').findOne({ targetId: proId, targetType: 'pro' });
      const existing = await D.collection('refund_decisions').findOne({ leadId: txn.leadId, proId });

      const isGuaranteed = score?.leadType === 'guaranteed';
      let basis=null;try{basis=await refundBasis(D,txn.leadId,proId);}catch{/* historical or inconsistent evidence is review-only */}
      const decision = isGuaranteed&&basis&&(!txn.purchaseAttempt||txn.revealedAt)
        ? evaluateRefund({ proId, leadId: txn.leadId, revealedAt: txn.revealedAt??txn.createdAt, creditCost: basis?.cost??Math.abs(txn.amount) }, events, lead, flag)
        : null;

      return {
        leadId: txn.leadId,
        serviceSlug: lead.serviceSlug,
        zip: lead.zip,
        budget: lead.budget,
        revealedAt: txn.revealedAt??txn.createdAt,
        creditCost: basis?.cost??Math.abs(txn.amount),
        grossCreditCost:Math.abs(txn.amount),automaticBonus:basis?.bonus??null,refundReviewRequired:!basis,
        leadType: score?.leadType ?? 'standard',
        intentScore: score?.intentScore ?? null,
        hps: score?.hps ?? null,
        isGuaranteed,
        contactAttempts: events.filter(e => e.event === 'contact').length,
        hasResponse: events.some(e => e.event === 'respond'),
        refundStatus: existing?.status ?? null,
        refundDecision: existing?.decision ?? null,
        evaluation: decision ? {
          decision: decision.decision,
          refundCredits: decision.refundCredits,
          reason: decision.reason,
          eligibleAt: decision.eligibleAt.toISOString(),
          readyToProcess: decision.readyToProcess,
        } : null,
      };
    }));

    const rows = results.filter(Boolean);
    const stats = {
      total: rows.length,
      guaranteed: rows.filter(r => r.isGuaranteed).length,
      eligibleForRefund: rows.filter(r => r.evaluation?.readyToProcess && r.evaluation?.refundCredits > 0 && !r.refundStatus).length,
      refundsApplied: rows.filter(r => r.refundStatus === 'applied').length,
    };

    return json({ ok: true, leads: rows, stats });
  } catch (err) { return json({error:'Guarantee summary unavailable'},503); }
}
