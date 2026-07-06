import { db, json, round2 } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

const PRICE_PER_CREDIT = 1.50;

/**
 * Apply a coupon to a base $ cost. Returns { cost, discount, applied }.
 * Coupon is consumed (timesUsed++) only on successful purchase.
 */
async function applyCoupon(D, code, baseCost) {
  const c = await D.collection('coupons').findOne({ code });
  if (!c) return { error: 'Invalid code' };
  if (c.disabled) return { error: 'Coupon disabled' };
  if (c.expiresAt && new Date(c.expiresAt).getTime() < Date.now()) return { error: 'Coupon expired' };
  if (c.maxUses && c.timesUsed >= c.maxUses) return { error: 'Coupon exhausted' };
  let discount = 0;
  if (c.percentOff) discount += baseCost * (c.percentOff / 100);
  if (c.amountOff)  discount += c.amountOff;
  discount = Math.min(baseCost, discount);
  return { coupon: c, discount: round2(discount), cost: round2(baseCost - discount) };
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { proId, credits: creditAmt, paymentMethodId, couponCode } = body;
    if (!proId) return json({ error: 'proId required' }, 400);
    const credits = parseInt(creditAmt) || 20;
    const baseCost = round2(credits * PRICE_PER_CREDIT);

    const D = await db();
    let cost = baseCost;
    let discount = 0;
    let couponApplied = null;

    if (couponCode) {
      const result = await applyCoupon(D, String(couponCode).trim().toUpperCase(), baseCost);
      if (result.error) return json({ error: result.error }, 400);
      cost = result.cost;
      discount = result.discount;
      couponApplied = result.coupon.code;
      // Consume one use
      await D.collection('coupons').updateOne({ code: couponApplied }, { $inc: { timesUsed: 1 } });
    }

    await D.collection('pro_profiles').updateOne({ id: proId }, { $inc: { credits } });
    await D.collection('credits_transactions').insertOne({
      id: uuidv4(), proId, amount: credits, type: 'purchase',
      cost, baseCost, discount, couponCode: couponApplied,
      paymentMethodId: paymentMethodId || 'mock_card', status: 'paid', createdAt: new Date()
    });
    const pro = await D.collection('pro_profiles').findOne({ id: proId });
    if (pro) await D.collection('notifications').insertOne({
      id: uuidv4(), userId: pro.userId, type: 'credit',
      title: 'Credits purchased',
      body: `${credits} credits added to your account ($${cost})${couponApplied ? ` — coupon ${couponApplied} saved $${discount}` : ''}`,
      link: '/pro/wallet', read: false, createdAt: new Date()
    });
    return json({
      ok: true, credits, cost, baseCost, discount, coupon: couponApplied,
      balance: pro?.credits || 0,
      receipt: { credits, cost: `$${cost}`, status: 'paid_mock', timestamp: new Date() }
    });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
