import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import { ownedProfile } from '@/lib/core-integrity.mjs';
import { v4 as uuidv4 } from 'uuid';

const BOOST_COST = 10;
const BOOST_DAYS = 7;

// GET /api/pro/boost?proId=xxx
export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    if (typeof proId!=='string'||!proId||proId.length>128) return json({ error: 'Invalid proId' }, 400);
    const D = await db();
    const pro = await ownedProfile(D,await getUserFromRequest(req,D),proId);
    if (!pro) return json({ error: 'pro not found' }, 404);
    const boost = pro.boostOrder || null;
    const active = !!(boost && new Date(boost.expiresAt) > new Date());
    return json({ active, boost: active ? boost : null, cost: BOOST_COST, days: BOOST_DAYS, balance: pro.credits || 0 });
  } catch (err) {
    return json({ error: 'Boost operation unavailable' }, 503);
  }
}

// POST /api/pro/boost  body: { proId }
export async function POST(req) {
  try {
    let body = {};
    try { body = await req.json(); } catch {}
    const { proId } = body;
    if (typeof proId!=='string'||!proId||proId.length>128) return json({ error: 'Invalid proId' }, 400);
    const D = await db();
    const pro = await ownedProfile(D,await getUserFromRequest(req,D),proId);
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
    const result=await D.collection('pro_profiles').updateOne(
      { id: pro.id,userId:pro.userId,credits:{$gte:BOOST_COST,$type:'number'},$or:[{boostOrder:null},{'boostOrder.expiresAt':{$lte:activatedAt}}] },
      { $inc: { credits: -BOOST_COST }, $set: { boostOrder, boostedUntil: expiresAt } }
    );
    if(result.modifiedCount!==1)return json({error:'Boost unavailable; refresh your balance'},409);
    await D.collection('credits_transactions').insertOne({
      id: boostOrder.id, proId:pro.id, amount: -BOOST_COST, type: 'boost',
      note: `Profile boost for ${BOOST_DAYS} days`, status: 'paid', createdAt: activatedAt,
    });
    await D.collection('notifications').insertOne({
      id: uuidv4(), userId: pro.userId, type: 'boost',
      title: 'Profile boosted!',
      body: `Your profile appears first in search for ${BOOST_DAYS} days.`,
      link: '/pro/dashboard', read: false, createdAt: activatedAt,
    });

    const updated = await D.collection('pro_profiles').findOne({ id:pro.id,userId:pro.userId });
    return json({ ok: true, boost: boostOrder, balance: updated.credits });
  } catch (err) {
    return json({ error: 'Boost operation unavailable' }, 503);
  }
}
