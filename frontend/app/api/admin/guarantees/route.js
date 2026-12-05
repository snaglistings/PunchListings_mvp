import {claimRefund} from '@/lib/refund-ledger.mjs';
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
  } catch (err) { return json({ error: 'Guarantee operation unavailable' }, 503); }
}

// Admin can override a pending review
export async function PATCH(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const body = await req.json();
    const { decisionId, decision, reason } = body;
    if (typeof decisionId!=='string'||!decisionId||decisionId.length>128|| (reason!==undefined&&typeof reason!=='string')) return json({ error: 'Invalid decision request' }, 400);

    const doc = await D.collection('refund_decisions').findOne({ id: decisionId });
    if (!doc) return json({ error: 'not found' }, 404);
    if (doc.status !== 'pending_review') return json({ error: 'not pending review' }, 409);
    if(!['admin_full','admin_partial','admin_none'].includes(decision))return json({error:'invalid decision'},400);
    const reveal=await D.collection('credits_transactions').findOne({leadId:doc.leadId,proId:doc.proId,type:{$in:['reveal','auto_reveal']}});
    const cost=Math.abs(reveal?.amount);
    if(!Number.isSafeInteger(cost))return json({error:'missing verified reveal'},409);
    const credits=decision==='admin_full'?cost:decision==='admin_partial'?Math.ceil(cost/2):0;
    await claimRefund(D,doc,{decision,amount:credits,reason:String(reason||'Admin override').slice(0,1000),adminId:actor.id});

    return json({ ok: true, decision, refundCredits: credits });
  } catch (err) { return json({ error: 'Guarantee operation unavailable' }, 503); }
}
