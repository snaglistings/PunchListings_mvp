import {getUserFromRequest} from '@/lib/jwt';
import {ownsPro} from '@/lib/core-integrity.mjs';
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
    const pro = await D.collection('pro_profiles').findOne({ id: proId }, { projection: { _id: 0, id:1,userId:1,autoRecharge: 1 } });
    if (!ownsPro(await getUserFromRequest(req,D),pro)) return json({ error: 'not found' }, 404);
    return json({ ...DEFAULTS, ...(pro.autoRecharge || {}),enabled:false });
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
    if (!ownsPro(await getUserFromRequest(req,D),pro)) return json({ error: 'not found' }, 404);

    if(body.enabled!==false)return json({error:'Verified automatic payment is not configured'},503);
    const next = {
      enabled: false,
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
