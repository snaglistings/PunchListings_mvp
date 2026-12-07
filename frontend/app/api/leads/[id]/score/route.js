import {verifiedGuestEmail} from '@/lib/guest-lead-verification.mjs';
import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {ownedProfile,ownsJob,isAdmin,publicLead} from '@/lib/core-integrity.mjs';
/**
 * POST /api/leads/[id]/score
 * Compute or re-compute the intent score + HPS for a lead.
 * Called automatically on lead creation and can be called by admin.
 */
import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';
import {
  computeIntentScore, computeHPS, computeLeadQuality,
  marketDemandScore, classifyLead, maxBuyersForType
} from '@/lib/scoring';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    if(!isAdmin(await actorFrom(req,D)))return json({error:'forbidden'},403);
    const lead = await D.collection('leads').findOne({ id });
    if (!lead) return json({ error: 'lead not found' }, 404);

    // Fetch client profile + abuse score
    const clientProfile = lead.clientId
      ? await D.collection('client_profiles').findOne({ userId: lead.clientId })
      : null;
    const clientFlag = lead.clientId
      ? await D.collection('guarantee_flags').findOne({ targetId: lead.clientId, targetType: 'client' })
      : null;
    const abuseScore = clientFlag?.score ?? 0;

    // Intent score
    const { intentScore, breakdown } = computeIntentScore(lead, clientProfile, abuseScore);

    // Verification status
    const verifs = await D.collection('lead_verifications').find({ leadId: id }).toArray();
    const emailVerified = verifiedGuestEmail(lead)||verifs.some(v => v.type === 'email' && v.verified);
    const phoneVerified = verifs.some(v => v.type === 'phone' && v.verified);

    // Market conditions: count recent leads in same service (last 30d)
    const thirtyAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const mktCount  = await D.collection('leads').countDocuments({ serviceSlug: lead.serviceSlug, createdAt: { $gte: thirtyAgo } });
    const marketConditions = marketDemandScore(mktCount);

    // Lead quality
    const leadQuality = computeLeadQuality(emailVerified, phoneVerified, intentScore);

    // HPS
    const hps = computeHPS({ leadQuality, userIntent: intentScore, marketConditions });
    const leadType  = classifyLead(hps);
    const maxBuyers = maxBuyersForType(leadType);

    const now = new Date();
    const existing = await D.collection('lead_scores').findOne({ leadId: id });
    const scoreDoc = {
      leadId: id, intentScore, hps, leadType, maxBuyers,
      leadQuality, marketConditions,
      breakdown, emailVerified, phoneVerified,
      updatedAt: now,
    };

    if (existing) {
      await D.collection('lead_scores').updateOne({ leadId: id }, { $set: scoreDoc });
    } else {
      await D.collection('lead_scores').insertOne({ id: uuidv4(), ...scoreDoc, createdAt: now });
    }

    // Back-patch lead document with denormalized fields for fast query
    await D.collection('leads').updateOne({ id }, {
      $set: { intentScore, isGuaranteed: leadType === 'guaranteed', leadType, verifiedEmail: emailVerified, verifiedPhone: phoneVerified }
    });

    return json({ ok: true, intentScore, hps, leadType, maxBuyers, breakdown });
  } catch (err) { return json({ error: err.message }, 500); }
}
