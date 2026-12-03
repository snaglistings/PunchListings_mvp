import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {ownedProfile,ownsJob,isAdmin,publicLead} from '@/lib/core-integrity.mjs';
/**
 * POST /api/leads/[id]/read   — Client marks a message as read
 * POST /api/leads/[id]/respond — Client logs a response to a pro
 * Body: { proId? }
 */
import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import { publishLeadEvent } from '@/lib/realtime';
import { v4 as uuidv4 } from 'uuid';

async function logEvent(req, params, eventType) {
  const { id } = await params;
  const D = await db();
  const user = await getUserFromRequest(req, D);
  const body = await req.json().catch(() => ({}));
  const proId = body.proId || null;

  const lead = await D.collection('leads').findOne({ id });
  if (!lead) return json({ error: 'lead not found' }, 404);

  // For respond/read: client must own the lead
  if (!ownsJob(user,lead)||(proId&&!lead.revealedBy?.includes(proId))) {
    return json({ error: 'not your lead' }, 403);
  }

  const entry = {
    id: uuidv4(), leadId: id, proId,
    event: eventType,
    data: { ...body },
    timestamp: new Date(),
  };
  await D.collection('lead_engagement_logs').insertOne(entry);
  publishLeadEvent(id, eventType, { proId, at: entry.timestamp.toISOString() });
  return json({ ok: true, event: entry.id });
}

export function POST(req, { params }) { return logEvent(req, params, 'respond'); }
