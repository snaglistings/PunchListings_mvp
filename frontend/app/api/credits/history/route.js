import { db, json, stripPwd } from '@/lib/api-helpers';

import {getUserFromRequest} from '@/lib/jwt';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    if (!proId) return json([]);
    const D = await db();
    const actor=await getUserFromRequest(req,D);
    if(!actor)return json({error:'unauthorized'},401);
    if(!['admin','subAdmin'].includes(actor.role)&&!(actor.role==='pro'&&await D.collection('pro_profiles').findOne({id:proId,userId:actor.id})))return json({error:'forbidden'},403);
    const txns = await D.collection('credits_transactions').find({ proId }).sort({ createdAt: -1 }).toArray();
    return json(txns.map(stripPwd));
  } catch (err) {
    return json({ error: 'history unavailable' }, 500);
  }
}
