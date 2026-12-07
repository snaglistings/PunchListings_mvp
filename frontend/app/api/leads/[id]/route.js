import {safeLead} from '@/lib/lead-purchase-ledger.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import { v4 as uuidv4 } from 'uuid';

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();

    // ── Auth ──────────────────────────────────────────────────────────────────
    const user = await getUserFromRequest(req, D);
    if (!user) return json({ error: 'Unauthorized' }, 401);

    const rows=await D.collection('leads').find({id}).limit(2).toArray();
    if(rows.length!==1)return json({error:'Lead not found or ambiguous'},404);
    const lead=rows[0];

    // ── Ownership: clientId match, or email fallback for legacy anonymous leads ─
    const isOwner=user.role==='client'&&typeof user.id==='string'&&lead.clientId===user.id;
    const exact={_id:lead._id,id:lead.id,clientId:user.id};
    if (!isOwner) return json({ error: 'Forbidden' }, 403);

    const body = await req.json();
    const { action } = body;

    // ── Cancel ────────────────────────────────────────────────────────────────
    if (action === 'cancel') {
      // Idempotent: already cancelled → success without re-notifying
      if (lead.status === 'cancelled') return json({ ok: true });

      const cancelled=await D.collection('leads').updateOne({...exact,status:lead.status,leadPurchaseHeldCount:{$in:[null,0]}},{$set:{status:'cancelled',cancelledAt:new Date()}});
      if(cancelled.modifiedCount!==1)return json({error:'Purchase pending or lead changed; retry'},409);
      // Notify pros who already revealed this lead (only on first cancel)
      const revealedBy = lead.revealedBy || [];
      if (revealedBy.length > 0) {
        const pros = await D.collection('pro_profiles').find({ id: { $in: revealedBy } }).toArray();
        const notifs = pros.map(p => ({
          id: uuidv4(), userId: p.userId, type: 'lead_cancelled',
          title: 'Service request cancelled',
          body: `A client cancelled their ${lead.serviceSlug?.replace(/-/g, ' ') || 'service'} request`,
          link: '/pro/dashboard?tab=leads', read: false, createdAt: new Date(),
        }));
        if (notifs.length > 0) await D.collection('notifications').insertMany(notifs);
      }
      return json({ ok: true });
    }

    // ── Edit ──────────────────────────────────────────────────────────────────
    // Server-side status gate: cancelled or closed leads cannot be edited
    if (lead.status === 'cancelled') return json({ error: 'Cannot edit a cancelled request' }, 403);
    if (lead.status === 'closed') return json({ error: 'Cannot edit a closed request' }, 403);

    const EDITABLE = ['details', 'budget', 'timing', 'zip'];
    const update = {};
    for (const k of EDITABLE) {
      if(body[k]!==undefined){if(typeof body[k]!=='string'||body[k].length>10000||(k==='zip'&&!/^\d{5}$/.test(body[k])))return json({error:'Invalid lead field'},422);update[k]=body[k];}
    }
    if (Object.keys(update).length === 0) return json({ error: 'No editable fields provided' }, 400);

    // Atomic lock: update only succeeds when revealedBy is still empty
    const result = await D.collection('leads').updateOne(
      { ...exact,status:{$in:['active','new','revealed','draft']},leadPurchaseHeldCount:{$in:[null,0]},$or: [{ revealedBy: { $exists: false } }, { revealedBy: { $size: 0 } }] },
      { $set: { ...update, updatedAt: new Date() } }
    );

    if (result.matchedCount === 0) {
      return json({ error: 'Cannot edit after a pro has unlocked this request' }, 403);
    }

    const updated = await D.collection('leads').findOne(exact);
    return json({ ok: true, lead: safeLead(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
