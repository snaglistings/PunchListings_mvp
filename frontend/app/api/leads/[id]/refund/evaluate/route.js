/**
 * POST /api/leads/[id]/refund/evaluate  — Evaluate refund eligibility (dry-run)
 * POST /api/leads/[id]/refund/process   — Actually process the refund
 * Body: { proId }
 */
import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import { requireRole } from '@/lib/rbac';
import {refundBasis} from '@/lib/refund-ledger.mjs';
import { evaluateRefund } from '@/lib/guarantee';
import { logAudit, ipFromReq } from '@/lib/audit';
import { publishLeadEvent } from '@/lib/realtime';
import { v4 as uuidv4 } from 'uuid';

async function getProId(req, D) {
  const user = await getUserFromRequest(req, D);
  if (user?.role === 'pro') {
    const p = await D.collection('pro_profiles').findOne({ userId: user.id });
    return p?.id;
  }
  return null;
}

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const user = await getUserFromRequest(req, D);
    const body = await req.json().catch(() => ({}));

    let proId = body.proId || await getProId(req, D);
    if (typeof proId!=='string'||!proId||proId.length>128) return json({ error: 'Invalid proId' }, 400);

    // Only the pro who revealed or an admin can evaluate
    const actor = user;
    if (!actor) return json({ error: 'unauthorized' }, 401);
    if (actor.role !== 'admin' && actor.role !== 'subAdmin') {
      if(actor.role!=='pro')return json({error:'forbidden'},403);
      const proProfile = await D.collection('pro_profiles').findOne({ userId: actor.id });
      if (proProfile?.id !== proId) return json({ error: 'forbidden' }, 403);
    }

    const lead = await D.collection('leads').findOne({ id });
    if (!lead) return json({ error: 'lead not found' }, 404);

    // Must be a guaranteed lead
    const score = await D.collection('lead_scores').findOne({ leadId: id });
    if (score?.leadType !== 'guaranteed') return json({ error: 'only guaranteed leads are refund eligible', leadType: score?.leadType ?? 'standard' }, 422);

    // Check this pro revealed the lead
    if (!(lead.revealedBy || []).includes(proId)) return json({ error: 'lead not revealed by this pro' }, 403);

    // Get reveal record
    const reveals=await D.collection('credits_transactions').find({leadId:id,proId,type:{$in:['reveal','auto_reveal']}}).limit(2).toArray();
    if(!reveals.length)return json({error:'reveal transaction not found'},404);
    if(reveals.length!==1||!Number.isSafeInteger(reveals[0].amount)||reveals[0].amount>=0)return json({error:'Purchase evidence requires review'},409);
    const reveal=reveals[0];
    if(reveal.purchaseAttempt&&!reveal.revealedAt)return json({error:'Purchase completion pending reconciliation'},409);

    const events = await D.collection('lead_engagement_logs').find({ leadId: id, proId }).sort({ timestamp: 1 }).toArray();
    const flag   = await D.collection('guarantee_flags').findOne({ targetId: proId, targetType: 'pro' });

    const existing = await D.collection('refund_decisions').findOne({leadId:id,proId,status:{$in:['applied','denied']}});
    if(existing)return json({ok:true,decision:existing.decision,status:existing.status,refundCredits:existing.refundCredits,reason:existing.reason,alreadyProcessed:true});
    let basis;try{basis=await refundBasis(D,id,proId);}catch{return json({error:'Purchase accounting requires review'},409);}
    const decision = evaluateRefund(
      { proId, leadId: id, revealedAt: reveal.revealedAt??reveal.createdAt, creditCost: basis.cost },
      events, lead, flag
    );


    return json({ ok: true, dryRun: true, ...decision, eligibleAt: decision.eligibleAt.toISOString(), leadType: score.leadType });
  } catch (err) { return json({ error: 'Refund evaluation unavailable' }, 503); }
}
