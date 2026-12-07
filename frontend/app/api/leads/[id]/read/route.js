import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {ownedProfile,ownsJob,isAdmin,publicLead} from '@/lib/core-integrity.mjs';
/**
 * POST /api/leads/[id]/read — Client marks pro's outreach as read
 */
import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import { publishLeadEvent } from '@/lib/realtime';
import { v4 as uuidv4 } from 'uuid';

export async function POST(req, { params }) {
  const { id } = await params;
  const D = await db();
  const user = await getUserFromRequest(req, D);
  const body = await req.json().catch(() => ({}));
  const proId = body.proId || null;
  const lead=await D.collection('leads').findOne({id});
  if(!lead||!ownsJob(user,lead)||(proId&&!lead.revealedBy?.includes(proId)))return json({error:'forbidden'},403);
  const entry = {
    id: uuidv4(), leadId: id, proId,
    event: 'read',
    data: {},
    timestamp: new Date(),
  };
  await D.collection('lead_engagement_logs').insertOne(entry);
  publishLeadEvent(id, 'read', { proId, at: entry.timestamp.toISOString() });
  return json({ ok: true, event: entry.id });
}
