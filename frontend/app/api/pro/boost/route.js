import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import { ownedNoteProfile as ownedPrivateProfile } from '@/lib/note-ownership.mjs';
import {BOOST_COST,BOOST_DAYS,purchaseBoost} from '@/lib/boost-ledger.mjs';

// GET /api/pro/boost?proId=xxx
export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    if (typeof proId!=='string'||!proId||proId.length>128) return json({ error: 'Invalid proId' }, 400);
    const D = await db();
    const ownership = await ownedPrivateProfile(D,await getUserFromRequest(req,D),proId);
    const pro = ownership?.profile;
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
    const ownership = await ownedPrivateProfile(D,await getUserFromRequest(req,D),proId);
    const pro = ownership?.profile;
    if (!pro) return json({ error: 'pro not found' }, 404);

    const r=await purchaseBoost(D,pro);
    return r.status===200?json({ok:true,boost:r.boost,balance:r.balance,replayed:!!r.replayed}):json({error:r.error},r.status);
  } catch (err) {
    return json({ error: 'Boost operation unavailable' }, 503);
  }
}
