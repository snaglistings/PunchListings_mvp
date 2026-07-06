/**
 * GET /api/admin/guarantees — Admin panel: pending refund decisions + fraud flags
 * ?status=pending_review|applied|denied|all  (default: pending_review)
 * ?limit=50
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);

    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status') || 'pending_review';
    const limit  = Math.min(200, parseInt(searchParams.get('limit') || '50', 10));

    const filter = status === 'all' ? {} : { status };
    const decisions = await D.collection('refund_decisions').find(filter).sort({ createdAt: -1 }).limit(limit).toArray();

    // Enrich with lead + pro info
    const enriched = await Promise.all(decisions.map(async d => {
      const lead = await D.collection('leads').findOne({ id: d.leadId }, { projection: { name: 1, serviceSlug: 1, zip: 1, _id: 0 } });
      const pro  = await D.collection('pro_profiles').findOne({ id: d.proId }, { projection: { businessName: 1, ownerName: 1, userId: 1, credits: 1, _id: 0 } });
      return { ...d, _id: undefined, lead, pro };
    }));

    // Fraud flags
    const flags = await D.collection('guarantee_flags').find({ resolvedAt: null }).sort({ score: -1 }).limit(50).toArray();

    // Stats
    const stats = {
      pendingReview: await D.collection('refund_decisions').countDocuments({ status: 'pending_review' }),
      autoFull:      await D.collection('refund_decisions').countDocuments({ decision: 'auto_full', status: 'applied' }),
      autoPartial:   await D.collection('refund_decisions').countDocuments({ decision: 'auto_partial', status: 'applied' }),
      autoNone:      await D.collection('refund_decisions').countDocuments({ decision: 'auto_none', status: 'applied' }),
      openFlags:     await D.collection('guarantee_flags').countDocuments({ resolvedAt: null }),
    };

    return json({ decisions: enriched.map(({ _id, ...d }) => d), flags: flags.map(({ _id, ...f }) => f), stats });
  } catch (err) { return json({ error: err.message }, 500); }
}

// Admin can override a pending review
export async function PATCH(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const body = await req.json();
    const { decisionId, decision, reason } = body;
    if (!decisionId) return json({ error: 'decisionId required' }, 400);

    const doc = await D.collection('refund_decisions').findOne({ id: decisionId });
    if (!doc) return json({ error: 'not found' }, 404);
    if (doc.status === 'applied') return json({ error: 'already applied' }, 409);

    const refundMap = { admin_full: Math.abs(doc.factors?.creditCost ?? 0), admin_partial: Math.ceil((doc.factors?.creditCost ?? 0) * 0.5), admin_none: 0 };
    const credits = refundMap[decision] ?? 0;

    await D.collection('refund_decisions').updateOne({ id: decisionId }, {
      $set: { decision, reason: reason || 'Admin override', refundCredits: credits, status: 'applied', appliedAt: new Date(), adminId: actor.id }
    });

    if (credits > 0) {
      await D.collection('pro_profiles').updateOne({ id: doc.proId }, { $inc: { credits } });
      await D.collection('credits_transactions').insertOne({
        id: doc.id + '_refund', proId: doc.proId, amount: credits, type: 'refund', status: 'paid',
        note: `Admin refund: ${reason}`, leadId: doc.leadId, refundDecisionId: decisionId, createdAt: new Date(),
      });
    }

    return json({ ok: true, decision, refundCredits: credits });
  } catch (err) { return json({ error: err.message }, 500); }
}
