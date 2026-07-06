/**
 * POST /api/leads/[id]/refund/process
 * Actually processes the refund decision and credits the pro.
 * Idempotent: safe to call multiple times.
 * Body: { proId, adminOverride?: { decision, reason } }
 */
import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import { evaluateRefund } from '@/lib/guarantee';
import { logAudit, ipFromReq } from '@/lib/audit';
import { publishLeadEvent } from '@/lib/realtime';
import { v4 as uuidv4 } from 'uuid';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const user = await getUserFromRequest(req, D);
    if (!user) return json({ error: 'unauthorized' }, 401);

    const body = await req.json().catch(() => ({}));
    let proId = body.proId;
    if (!proId && user.role === 'pro') {
      const p = await D.collection('pro_profiles').findOne({ userId: user.id });
      proId = p?.id;
    }
    if (!proId) return json({ error: 'proId required' }, 400);

    // Idempotency guard
    const existing = await D.collection('refund_decisions').findOne({ leadId: id, proId, status: 'applied' });
    if (existing) return json({ ok: true, alreadyProcessed: true, decision: existing.decision, refundCredits: existing.refundCredits });

    const lead = await D.collection('leads').findOne({ id });
    if (!lead) return json({ error: 'lead not found' }, 404);

    const score = await D.collection('lead_scores').findOne({ leadId: id });
    if (score?.leadType !== 'guaranteed') return json({ error: 'only guaranteed leads support refunds', leadType: score?.leadType ?? 'standard' }, 422);

    if (!(lead.revealedBy || []).includes(proId)) return json({ error: 'lead not revealed by this pro' }, 403);

    const reveal = await D.collection('credits_transactions').findOne({ leadId: id, proId, type: { $in: ['reveal', 'auto_reveal'] } });
    if (!reveal) return json({ error: 'reveal transaction not found' }, 404);

    const events = await D.collection('lead_engagement_logs').find({ leadId: id, proId }).sort({ timestamp: 1 }).toArray();
    const flag   = await D.collection('guarantee_flags').findOne({ targetId: proId, targetType: 'pro' });

    let decision = evaluateRefund(
      { proId, leadId: id, revealedAt: reveal.createdAt, creditCost: Math.abs(reveal.amount) },
      events, lead, flag
    );

    // Admin can override
    if (body.adminOverride && (user.role === 'admin' || user.role === 'subAdmin')) {
      decision = { ...decision, ...body.adminOverride, adminOverride: true };
    }

    // Not yet ready to process
    if (!decision.readyToProcess && !body.adminOverride) {
      return json({ ok: false, readyAt: decision.eligibleAt.toISOString(), message: 'Evaluation window not yet passed' });
    }

    // Record decision (pending first for audit trail)
    const decisionDoc = {
      id: uuidv4(), leadId: id, proId,
      decision: decision.decision, refundCredits: decision.refundCredits,
      reason: decision.reason, factors: decision.factors,
      status: decision.decision === 'manual_review' ? 'pending_review' : 'applied',
      appliedAt: decision.decision !== 'manual_review' ? new Date() : null,
      adminId: user.role === 'admin' ? user.id : null,
      adminOverride: !!body.adminOverride,
      createdAt: new Date(),
    };
    await D.collection('refund_decisions').insertOne(decisionDoc);

    // Apply credits if refund earned
    if (decision.refundCredits > 0 && decision.decision !== 'manual_review') {
      await D.collection('pro_profiles').updateOne({ id: proId }, { $inc: { credits: decision.refundCredits } });
      await D.collection('credits_transactions').insertOne({
        id: uuidv4(), proId, amount: decision.refundCredits,
        type: 'refund', status: 'paid',
        note: `Guarantee refund: ${decision.reason}`,
        leadId: id, refundDecisionId: decisionDoc.id,
        createdAt: new Date(),
      });
      // Notify pro
      const pro = await D.collection('pro_profiles').findOne({ id: proId });
      if (pro) {
        await D.collection('notifications').insertOne({
          id: uuidv4(), userId: pro.userId, type: 'credit',
          title: `+${decision.refundCredits} credits refunded`,
          body: `Guarantee refund for lead ${id.slice(0,8)}: ${decision.reason}`,
          link: '/pro/wallet', read: false, createdAt: new Date(),
        });
      }
    }

    // Manual review → notify admin
    if (decision.decision === 'manual_review') {
      await D.collection('notifications').insertOne({
        id: uuidv4(), userId: 'ADMIN_BROADCAST', type: 'guarantee_review',
        title: 'Guarantee refund needs review',
        body: `Lead ${id.slice(0,8)} for pro ${proId.slice(0,8)}: ${decision.reason}`,
        link: '/admin/dashboard?tab=guarantees', read: false, createdAt: new Date(),
      });
    }

    publishLeadEvent(id, 'refund_processed', { proId, decision: decision.decision, credits: decision.refundCredits });
    await logAudit(D, { actorId: user.id, actorRole: user.role, action: 'guarantee.refund', target: { type: 'lead', id, proId }, after: decisionDoc, ip: ipFromReq(req), ua: req.headers.get('user-agent') });

    return json({ ok: true, decision: decision.decision, refundCredits: decision.refundCredits, reason: decision.reason, status: decisionDoc.status });
  } catch (err) { return json({ error: err.message }, 500); }
}
