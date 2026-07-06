import { db, json, stripPwd, homeProScore } from '@/lib/api-helpers';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');
    if (!userId) return json([]);
    const D = await db();
    const cp = await D.collection('client_profiles').findOne({ userId });
    if (!cp) return json([]);
    const favIds = cp.favorites || [];
    if (favIds.length === 0) return json([]);
    const pros = await D.collection('pro_profiles').find({ id: { $in: favIds } }).toArray();
    return json(pros.map(p => ({ ...stripPwd(p), homeProScore: homeProScore(p) })));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { userId, proId } = body;
    if (!userId || !proId) return json({ error: 'userId and proId required' }, 400);
    const D = await db();
    await D.collection('client_profiles').updateOne({ userId }, { $addToSet: { favorites: proId } }, { upsert: true });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
