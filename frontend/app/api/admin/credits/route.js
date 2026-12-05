/**
 * POST /api/admin/credits          — grant/adjust credits for a pro
 * GET  /api/admin/credits?proId=   — get wallet history for a pro (admin view)
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { claimAdjustment, AdjustmentError } from '@/lib/admin-adjustment-ledger.mjs';

export async function GET(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    let query = proId ? { proId } : {};
    // If proId is a userId (not a pro_profile id), resolve it
    if (proId) {
      const pro = await D.collection('pro_profiles').findOne({ $or: [{ id: proId }, { userId: proId }] });
      if (pro) query = { proId: pro.id };
    }
    const txns = await D.collection('credits_transactions').find(query).sort({ createdAt: -1 }).limit(200).toArray();
    return json(txns.map(stripPwd));
  } catch (err) { return json({ error: 'Credit history unavailable' }, 503); }
}

export async function POST(req) {
  try {
    const D=await db(),actor=await requireAdminOrSubAdmin(req,D);
    if(!actor)return json({error:'forbidden'},403);
    let body;try{body=await req.json();}catch{return json({error:'Invalid adjustment'},400);}
    const result=await claimAdjustment(D,actor,body);
    return json({ok:true,balance:result.balance,transaction:stripPwd(result.transaction)});
  }catch(err){return err instanceof AdjustmentError?json({error:err.message},err.status):json({error:'Adjustment outcome unavailable; retry with the same operation identifier'},503);}
}
