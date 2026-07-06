/**
 * Auto credit recharge — pro opts-in to automatic top-up when balance
 * drops below a threshold. The actual recharge happens inline in
 * `/api/leads/[id]/reveal` after a successful reveal (mock payment).
 *
 *   GET  /api/credits/auto-recharge?proId=<id>
 *     → { enabled, threshold, amount, paymentMethodId }
 *
 *   POST /api/credits/auto-recharge
 *     body: { proId, enabled, threshold?, amount?, paymentMethodId? }
 *     → { ok: true, autoRecharge: {...} }
 */
import { db, json } from '@/lib/api-helpers';

const DEFAULTS = { enabled: false, threshold: 5, amount: 20, paymentMethodId: 'mock_card' };

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    if (!proId) return json({ error: 'proId required' }, 400);
    const D = await db();
    const pro = await D.collection('pro_profiles').findOne({ id: proId }, { projection: { _id: 0, autoRecharge: 1 } });
    if (!pro) return json({ error: 'pro not found' }, 404);
    return json({ ...DEFAULTS, ...(pro.autoRecharge || {}) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { proId } = body || {};
    if (!proId) return json({ error: 'proId required' }, 400);
    const D = await db();
    const pro = await D.collection('pro_profiles').findOne({ id: proId });
    if (!pro) return json({ error: 'pro not found' }, 404);

    const next = {
      enabled: !!body.enabled,
      threshold: Math.max(1, Math.min(100, Number(body.threshold ?? pro.autoRecharge?.threshold ?? DEFAULTS.threshold))),
      amount:    Math.max(5, Math.min(500, Number(body.amount ?? pro.autoRecharge?.amount ?? DEFAULTS.amount))),
      paymentMethodId: body.paymentMethodId || pro.autoRecharge?.paymentMethodId || DEFAULTS.paymentMethodId,
      updatedAt: new Date(),
    };
    await D.collection('pro_profiles').updateOne({ id: proId }, { $set: { autoRecharge: next } });
    return json({ ok: true, autoRecharge: next });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
