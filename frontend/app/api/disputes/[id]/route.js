import {getUserFromRequest} from '@/lib/jwt';
import {isAdmin,ownsPro,ownedProfile,uniqueProfile} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';
// Email delivery is recovered from durable source events; in-app notices remain independent.

const VALID_STATUSES = ['open', 'in_review', 'resolved', 'closed'];

// GET /api/disputes/[id] — full dispute with timeline
export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const d = await D.collection('disputes').findOne({ id });
    if (!d||d._id==null||await D.collection('disputes').findOne({id,_id:{$ne:d._id}})) return json({ error: 'not found' }, 404);
    const actor=await getUserFromRequest(req,D);
    if(!actor)return json({error:'unauthorized'},401);
    const pro=d.proId&&actor.role==='pro'?await ownedProfile(D,actor,d.proId):null;
    if(!isAdmin(actor)&&!(actor.role==='client'&&actor.id===d.clientId)&&!(ownsPro(actor,pro)&&pro.id===d.proId))return json({error:'not found'},404);
    const {_id,disputeEmailEvents,disputeEmailProfileId,disputeEmailProUserId,disputeEmailVersion,...visible}=d;return json(stripPwd(visible));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

async function notifyParties(D, dispute, event) {
  const lookups = [];
  if (dispute.clientId) lookups.push(D.collection('users').findOne({ id: dispute.clientId }));
  if (dispute.proId) {
    // proId may be a pro_profiles.id; resolve to user via userId
    lookups.push(uniqueProfile(D,dispute.proId).then(async (pp) => {
      if (!pp||pp.id!==dispute.proId) return null;
      return D.collection('users').findOne({ id: pp.userId });
    }));
  }
  const recipients = (await Promise.all(lookups)).filter(Boolean);
  // In-app notification for each recipient
  for (const u of recipients) {
    await D.collection('notifications').insertOne({
      id: uuidv4(),
      userId: u.id,
      type: 'dispute',
      title: `Dispute update — ${event}`,
      body: `"${dispute.subject}" → ${dispute.status}`,
      link: `/dispute/${dispute.id}`,
      read: false,
      createdAt: new Date(),
    });

  }
}

// PATCH /api/disputes/[id]
// body may include: status, resolution, adminNote, evidenceUrl
export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const { status, resolution, adminNote, evidenceUrl, adminId } = body || {};
    const D = await db();
    const actor=await getUserFromRequest(req,D);
    if(!isAdmin(actor))return json({error:'forbidden'},403);
    const existing = await D.collection('disputes').findOne({ id });
    if (!existing||existing._id==null||await D.collection('disputes').findOne({id,_id:{$ne:existing._id}})) return json({ error: 'not found' }, 404);

    if (status && !VALID_STATUSES.includes(status)) {
      return json({ error: `invalid status. Allowed: ${VALID_STATUSES.join(', ')}` }, 400);
    }

    const now = new Date();
    const update = { updatedAt: now };
    const timelinePush = [];

    if (status && status !== existing.status) {
      update.status = status;
      if (status === 'resolved' && resolution !== undefined) update.resolution = String(resolution || '');
      if (status === 'closed') update.closedAt = now;
      timelinePush.push({
        id: uuidv4(),
        type: 'status_change',
        from: existing.status,
        to: status,
        actorId: actor.id,
        at: now,
      });
    }
    if (resolution !== undefined && (!status || status !== 'resolved')) {
      // explicit resolution edit
      update.resolution = String(resolution || '');
    }
    if (adminNote && String(adminNote).trim()) {
      timelinePush.push({
        id: uuidv4(),
        type: 'note',
        body: String(adminNote).trim(),
        actorId: actor.id,
        at: now,
      });
    }
    if (evidenceUrl && String(evidenceUrl).trim()) {
      timelinePush.push({
        id: uuidv4(),
        type: 'evidence',
        url: String(evidenceUrl).trim(),
        actorId: actor.id,
        at: now,
      });
    }

    const ops = { $set: update };
    if (timelinePush.length) ops.$push = { timeline: { $each: timelinePush } };
    const transition=timelinePush.find(t=>t.type==='status_change'&&t.to==='resolved');
    if(transition&&existing.disputeEmailVersion===1){
      // Historical disputes lack trustworthy participant bindings: no implicit
      // backfill. Newly created disputes retain every distinct resolved event.
      ops.$push={...ops.$push,disputeEmailEvents:{id:transition.id,name:'dispute-resolved',at:now}};
    }
    const identity={_id:existing._id,id,clientId:existing.clientId,proId:existing.proId,status:existing.status,updatedAt:existing.updatedAt??{$exists:false}};
    const written=await D.collection('disputes').updateOne(identity,ops);
    if(written.matchedCount!==1)return json({error:'Dispute changed; reload'},409);
    const dispute=await D.collection('disputes').findOne({_id:existing._id,id,clientId:existing.clientId,proId:existing.proId},{projection:{_id:0}});
    if(!dispute)return json({error:'Dispute changed; reload'},409);

    // Notify parties only on meaningful events
    const event = status && status !== existing.status
      ? `status changed to ${status}`
      : adminNote ? 'admin added a note'
      : evidenceUrl ? 'evidence attached'
      : null;
    if (event) {
      try { await notifyParties(D, dispute, event); } catch (e) { console.error('notifyParties:', e.message); }
    }

    const {disputeEmailEvents,disputeEmailProfileId,disputeEmailProUserId,disputeEmailVersion,...visible}=dispute;
    return json({ ok: true, dispute: stripPwd(visible) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
