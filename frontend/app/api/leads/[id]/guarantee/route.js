/**
 * GET /api/leads/[id]/guarantee
 * Returns full guarantee status for a lead: score, verification, type, eligibility.
 */
import {leadCap} from '@/lib/lead-purchase-ledger.mjs';
import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const lead = await D.collection('leads').findOne({ id });
    if (!lead) return json({ error: 'lead not found' }, 404);

    const actor=await getUserFromRequest(req,D);
    if(!actor||(!['admin','subAdmin','pro'].includes(actor.role)&&!(actor.role==='client'&&actor.id===lead.clientId)))return json({error:'forbidden'},403);
    const score   = await D.collection('lead_scores').findOne({ leadId: id });
    const verif   = await D.collection('lead_verifications').find({ leadId: id }).toArray();
    const flag    = await D.collection('guarantee_flags').findOne({ targetId: id, targetType: 'lead' });

    const emailVerif = verif.find(v => v.type === 'email');
    const phoneVerif = verif.find(v => v.type === 'phone');

    // Count active reveals (don't expose locked contacts, just the count)
    const revealCount = (lead.revealedBy || []).length;
    const maxBuyers = leadCap(score);
    const held=Number.isSafeInteger(lead.leadPurchaseHeldCount)&&lead.leadPurchaseHeldCount>=0?lead.leadPurchaseHeldCount:0;

    return json({
      leadId: id,
      leadType:      score?.leadType      ?? 'standard',
      isGuaranteed:  score?.leadType === 'guaranteed',
      intentScore:   score?.intentScore   ?? null,
      hps:           score?.hps           ?? null,
      breakdown:     score?.breakdown     ?? null,
      verification: {
        email: { sent: !!emailVerif, verified: !!emailVerif?.verified, at: emailVerif?.verifiedAt },
        phone: { sent: !!phoneVerif, verified: !!phoneVerif?.verified, at: phoneVerif?.verifiedAt },
      },
      maxBuyers,
      buyersRemaining: Math.max(0, maxBuyers - revealCount - held),
      fraudFlag: !!flag,
      scoredAt: score?.updatedAt ?? score?.createdAt ?? null,
    });
  } catch (err) { return json({ error: err.message }, 500); }
}
