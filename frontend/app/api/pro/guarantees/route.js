/**
 * GET /api/pro/guarantees — Pro's guarantee summary + eligible refunds
 */
import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import { evaluateRefund } from '@/lib/guarantee';

export async function GET(req) {
  try {
    const D = await db();
    const user = await getUserFromRequest(req, D);
    if (!user) return json({ error: 'unauthorized' }, 401);

    const { searchParams } = new URL(req.url);
    let proId = searchParams.get('proId');

    if (!proId) {
      const p = await D.collection('pro_profiles').findOne({ userId: user.id });
      proId = p?.id;
    }
    if (!proId) return json({ error: 'proId not found' }, 404);

    // All guaranteed leads this pro has revealed
    const revealTxns = await D.collection('credits_transactions').find({
      proId, type: { $in: ['reveal', 'auto_reveal'] }
    }).sort({ createdAt: -1 }).limit(50).toArray();

    const results = await Promise.all(revealTxns.map(async txn => {
      const lead  = await D.collection('leads').findOne({ id: txn.leadId });
      if (!lead) return null;
      const score = await D.collection('lead_scores').findOne({ leadId: txn.leadId });
      const events= await D.collection('lead_engagement_logs').find({ leadId: txn.leadId, proId }).toArray();
      const flag  = await D.collection('guarantee_flags').findOne({ targetId: proId, targetType: 'pro' });
      const existing = await D.collection('refund_decisions').findOne({ leadId: txn.leadId, proId });

      const isGuaranteed = score?.leadType === 'guaranteed';
      const decision = isGuaranteed
        ? evaluateRefund({ proId, leadId: txn.leadId, revealedAt: txn.createdAt, creditCost: Math.abs(txn.amount) }, events, lead, flag)
        : null;

      return {
        leadId: txn.leadId,
        serviceSlug: lead.serviceSlug,
        zip: lead.zip,
        budget: lead.budget,
        revealedAt: txn.createdAt,
        creditCost: Math.abs(txn.amount),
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
  } catch (err) { return json({ error: err.message }, 500); }
}
