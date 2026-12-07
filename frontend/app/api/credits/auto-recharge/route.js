import {getUserFromRequest} from '@/lib/jwt';
import {ownedProfile,exactProfileFilter} from '@/lib/core-integrity.mjs';
/**
 * Stored recharge preferences. Automatic charging is disabled.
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

async function ownedRechargeProfile(req, D, proId) {
  const actor = await getUserFromRequest(req, D);
  const profile=await ownedProfile(D,actor,proId);
  return profile?.id===proId?profile:null;
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    if (!proId) return json({ error: 'proId required' }, 400);
    const D = await db();
    const pro = await ownedRechargeProfile(req, D, proId);
    if (!pro) return json({ error: 'not found' }, 404);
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
    const pro = await ownedRechargeProfile(req, D, proId);
    if (!pro) return json({ error: 'not found' }, 404);

    if(body.enabled!==false)return json({error:'Verified automatic payment is not configured'},503);
    const next = {
      enabled: false,
      threshold: Math.max(1, Math.min(100, Number(body.threshold ?? pro.autoRecharge?.threshold ?? DEFAULTS.threshold))),
      amount:    Math.max(5, Math.min(500, Number(body.amount ?? pro.autoRecharge?.amount ?? DEFAULTS.amount))),
      paymentMethodId: body.paymentMethodId || pro.autoRecharge?.paymentMethodId || DEFAULTS.paymentMethodId,
      updatedAt: new Date(),
    };
    const result = await D.collection('pro_profiles').updateOne(
      exactProfileFilter(pro),
      { $set: { autoRecharge: next } }
    );
    if (!result.matchedCount) return json({ error: 'not found' }, 404);
    return json({ ok: true, autoRecharge: next });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
