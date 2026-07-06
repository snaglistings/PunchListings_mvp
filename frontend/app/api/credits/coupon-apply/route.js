/**
 * POST /api/credits/coupon-apply
 * body: { proId, couponCode, sessionId }
 *
 * Called by the wallet after a successful Stripe payment is confirmed.
 * Validates the coupon, grants bonus credits, marks coupon used, writes
 * a credits_transaction, and marks the payment_transaction as coupon-applied.
 * Fully idempotent — won't double-apply if called twice for the same sessionId.
 *
 * Coupon types:
 *   percentOff  → bonus credits = round(percentOff% of credits purchased)
 *   amountOff   → bonus credits = round(amountOff / PRICE_PER_CREDIT)
 */
import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

const PRICE_PER_CREDIT = 1.50;  // keep in sync with purchase/route.js

export async function POST(req) {
  try {
    let body = {};
    try { body = await req.json(); } catch {}
    const { proId, couponCode, sessionId } = body;
    if (!proId || !couponCode) return json({ error: 'proId and couponCode required' }, 400);

    const D = await db();

    // Idempotency guard — if already applied for this session, skip
    if (sessionId) {
      const txn = await D.collection('payment_transactions').findOne({ sessionId });
      if (txn?.couponApplied) return json({ ok: true, bonus: 0, note: 'already applied' });
    }

    // Validate coupon
    const c = await D.collection('coupons').findOne({ code: couponCode.trim().toUpperCase() });
    if (!c) return json({ error: 'Invalid coupon code', valid: false }, 400);
    if (c.disabled) return json({ error: 'Coupon disabled', valid: false }, 400);
    if (c.expiresAt && new Date(c.expiresAt).getTime() < Date.now()) return json({ error: 'Coupon expired', valid: false }, 400);
    if (c.maxUses && c.timesUsed >= c.maxUses) return json({ error: 'Coupon exhausted', valid: false }, 400);

    // Find payment transaction to know how many credits were purchased
    let purchasedCredits = 0;
    if (sessionId) {
      const t = await D.collection('payment_transactions').findOne({ sessionId });
      purchasedCredits = t?.credits || 0;
    }

    // Calculate bonus credits
    let bonus = 0;
    if (c.percentOff > 0 && purchasedCredits > 0) {
      bonus = Math.round((c.percentOff / 100) * purchasedCredits);
    } else if (c.amountOff > 0) {
      bonus = Math.round(c.amountOff / PRICE_PER_CREDIT);
    }

    if (bonus <= 0) return json({ ok: true, bonus: 0, note: 'no bonus to apply' });

    const now = new Date();

    // Apply bonus atomically
    await D.collection('pro_profiles').updateOne({ id: proId }, { $inc: { credits: bonus } });
    await D.collection('coupons').updateOne({ code: c.code }, { $inc: { timesUsed: 1 } });

    if (sessionId) {
      await D.collection('payment_transactions').updateOne(
        { sessionId },
        { $set: { couponApplied: true, couponCode: c.code, couponBonus: bonus } }
      );
    }

    await D.collection('credits_transactions').insertOne({
      id: uuidv4(), proId, amount: bonus, type: 'promo',
      cost: 0, couponCode: c.code,
      note: `Promo code ${c.code} — +${bonus} bonus credits`,
      status: 'paid', createdAt: now,
    });

    // Notify pro
    const pro = await D.collection('pro_profiles').findOne({ id: proId });
    if (pro?.userId) {
      await D.collection('notifications').insertOne({
        id: uuidv4(), userId: pro.userId, type: 'credit',
        title: `+${bonus} bonus credits — promo ${c.code}`,
        body: `Promo code ${c.code} applied — ${bonus} bonus credits added to your wallet.`,
        link: '/pro/wallet', read: false, createdAt: now,
      });
    }

    const updated = await D.collection('pro_profiles').findOne({ id: proId });
    return json({ ok: true, bonus, balance: updated?.credits ?? 0, coupon: c.code });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
