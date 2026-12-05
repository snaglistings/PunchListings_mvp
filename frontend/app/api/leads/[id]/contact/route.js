import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {ownedProfile,ownsJob,isAdmin,publicLead} from '@/lib/core-integrity.mjs';
/**
 * POST /api/leads/[id]/contact  — Pro logs a contact attempt
 * Body: { proId, messageLength?, channel?: 'sms'|'email'|'platform' }
 * Used by the engagement tracking system; fires realtime event.
 */
import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import { publishLeadEvent } from '@/lib/realtime';
import { v4 as uuidv4 } from 'uuid';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const user = await getUserFromRequest(req, D);
    const body = await req.json();

    // Accept proId from body OR from JWT
    let proId = body.proId;
    if (!proId && user?.role === 'pro') {
      const p = await D.collection('pro_profiles').findOne({ userId: user.id });
      proId = p?.id;
    }
    if (!proId||!await ownedProfile(D,user,proId)) return json({ error: 'forbidden' }, 403);

    const lead = await D.collection('leads').findOne({ id });
    if (!lead) return json({ error: 'lead not found' }, 404);

    // Check that this pro has revealed this lead
    const hasRevealed = (lead.revealedBy || []).includes(proId);
    if (!hasRevealed) return json({ error: 'lead not revealed by this pro' }, 403);

    const now = new Date();
    const logEntry = {
      id: uuidv4(), leadId: id, proId,
      event: 'contact',
      data: {
        channel: body.channel || 'platform',
        messageLength: body.messageLength ?? null,
        note: body.note || '',
      },
      timestamp: now,
    };
    await D.collection('lead_engagement_logs').insertOne(logEntry);

    // Publish realtime event (admin + pro)
    publishLeadEvent(id, 'contact', { proId, at: now.toISOString() });

    return json({ ok: true, logged: true, event: logEntry.id });
  } catch (err) { return json({ error: err.message }, 500); }
}
