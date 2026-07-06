import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

const BOOST_COST = 10;
const BOOST_DAYS = 7;

// GET /api/pro/boost?proId=xxx
export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    if (!proId) return json({ error: 'proId required' }, 400);
    const D = await db();
    const pro = await D.collection('pro_profiles').findOne({ id: proId }, { projection: { _id: 0, boostOrder: 1, credits: 1 } });
    if (!pro) return json({ error: 'pro not found' }, 404);
    const boost = pro.boostOrder || null;
    const active = !!(boost && new Date(boost.expiresAt) > new Date());
    return json({ active, boost: active ? boost : null, cost: BOOST_COST, days: BOOST_DAYS, balance: pro.credits || 0 });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

// POST /api/pro/boost  body: { proId }
export async function POST(req) {
  try {
    let body = {};
    try { body = await req.json(); } catch {}
    const { proId } = body;
    if (!proId) return json({ error: 'proId required' }, 400);
    const D = await db();
    const pro = await D.collection('pro_profiles').findOne({ id: proId });
    if (!pro) return json({ error: 'pro not found' }, 404);

    // One active boost at a time
    if (pro.boostOrder && new Date(pro.boostOrder.expiresAt) > new Date()) {
      return json({ error: 'Already have an active boost', expiresAt: pro.boostOrder.expiresAt }, 409);
    }
    if ((pro.credits || 0) < BOOST_COST) {
      return json({ error: 'Not enough credits', needed: BOOST_COST, balance: pro.credits || 0 }, 402);
    }

    const activatedAt = new Date();
    const expiresAt = new Date(activatedAt.getTime() + BOOST_DAYS * 86400000);
    const boostOrder = { id: uuidv4(), activatedAt, expiresAt, cost: BOOST_COST };

    // Atomic: deduct credits + set boostOrder + set boostedUntil
    await D.collection('pro_profiles').updateOne(
      { id: proId },
      { $inc: { credits: -BOOST_COST }, $set: { boostOrder, boostedUntil: expiresAt } }
    );
    await D.collection('credits_transactions').insertOne({
      id: uuidv4(), proId, amount: -BOOST_COST, type: 'boost',
      note: `Profile boost for ${BOOST_DAYS} days`, status: 'paid', createdAt: activatedAt,
    });
    await D.collection('notifications').insertOne({
      id: uuidv4(), userId: pro.userId, type: 'boost',
      title: 'Profile boosted!',
      body: `Your profile appears first in search for ${BOOST_DAYS} days.`,
      link: '/pro/dashboard', read: false, createdAt: activatedAt,
    });

    const updated = await D.collection('pro_profiles').findOne({ id: proId });
    return json({ ok: true, boost: boostOrder, balance: updated.credits });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
