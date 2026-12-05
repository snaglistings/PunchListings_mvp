import {getUserFromRequest} from '@/lib/jwt';
import {ownedProfile} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    if (!proId) return json([]);
    const D = await db();
    const pro=await ownedProfile(D,await getUserFromRequest(req,D),proId);
    if (!pro || typeof pro.id !== 'string' || !pro.id.trim()) return json({error:'not found'},404);
    // Legacy ledger rows identify the recipient by profile ID alone.
    const otherProfile = await D.collection('pro_profiles').findOne(
      { id: pro.id, _id: { $ne: pro._id } },
      { projection: { _id: 1 } }
    );
    if (otherProfile) return json({error:'not found'},404);
    const txns = await D.collection('credits_transactions').find({ proId:pro.id }).sort({ createdAt: -1 }).toArray();
    return json(txns.map(stripPwd));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
