/**
 * POST /api/admin/credits          — grant/adjust credits for a pro
 * GET  /api/admin/credits?proId=   — get wallet history for a pro (admin view)
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    let query = proId ? { proId } : {};
    // If proId is a userId (not a pro_profile id), resolve it
    if (proId) {
      const pro = await D.collection('pro_profiles').findOne({ $or: [{ id: proId }, { userId: proId }] });
      if (pro) query = { proId: pro.id };
    }
    const txns = await D.collection('credits_transactions').find(query).sort({ createdAt: -1 }).limit(200).toArray();
    return json(txns.map(stripPwd));
  } catch (err) { return json({ error: err.message }, 500); }
}

export async function POST(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const body = await req.json();
    const { proId, amount, reason, type = 'admin_grant' } = body;
    if (!proId) return json({ error: 'proId required' }, 400);
    const credits = parseInt(amount);
    if (!credits || credits === 0) return json({ error: 'amount must be non-zero integer' }, 400);
    const pro = await D.collection('pro_profiles').findOne({ $or: [{ id: proId }, { userId: proId }] });
    if (!pro) return json({ error: 'pro not found' }, 404);
    const proProfileId = pro.id;
    const before = pro.credits || 0;
    await D.collection('pro_profiles').updateOne({ id: proProfileId }, { $inc: { credits } });
    const txn = {
      id: uuidv4(), proId: proProfileId, amount: credits, type,
      cost: 0, status: 'paid',
      reason: reason || `Admin adjustment by ${actor.name || actor.email}`,
      adminId: actor.id, createdAt: new Date(),
    };
    await D.collection('credits_transactions').insertOne(txn);
    await D.collection('notifications').insertOne({
      id: uuidv4(), userId: pro.userId, type: 'credit',
      title: credits > 0 ? `+${credits} credits granted` : `${credits} credits adjusted`,
      body: `${reason || 'Admin credit adjustment'} — New balance: ${before + credits} credits.`,
      link: '/pro/wallet', read: false, createdAt: new Date(),
    });
    await logAudit(D, {
      actorId: actor.id, actorRole: actor.role, action: 'credits.admin_adjust',
      target: { type: 'pro', id: proProfileId },
      before: { credits: before }, after: { credits: before + credits, delta: credits },
      ip: ipFromReq(req), ua: req.headers.get('user-agent'),
    });
    const updated = await D.collection('pro_profiles').findOne({ id: proProfileId });
    return json({ ok: true, balance: updated?.credits || 0, transaction: stripPwd(txn) });
  } catch (err) { return json({ error: err.message }, 500); }
}
