import {validEstimate} from '@/lib/estimate-share.mjs';
import {getUserFromRequest} from '@/lib/jwt';
import {notifyJobUser} from '@/lib/job-email';
/**
 * POST /api/quotes/[id]/accept
 *
 * Records a client acceptance/approval of an estimate. Sets status='accepted'
 * (unless already 'approved' which is the post-convert state) and appends a
 * history entry. Notifies the pro.
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const D = await db();
    const q = await D.collection('quotes').findOne({ id });
    if (!q) return json({ error: 'not found' }, 404);
    const actor=await getUserFromRequest(req,D);
    const linkedJob=q.leadId ? await D.collection('jobs').findOne({leadId:q.leadId,assignedProId:q.proId}) : null;
    if(!(actor?.role==='client'&&linkedJob?.clientId===actor.id)&&!validEstimate(id,req.headers.get('x-estimate-token'),process.env.ESTIMATE_SHARE_SECRET)) return json({error:'forbidden'},403);


    const historyEntry = {
      id: uuidv4(),
      type: 'accepted',
      at: new Date(),
      actorRole: 'client',
      actorId: actor?.id || null,
      actorName: q.clientName || null,
      note: body.note || null,
    };

    const $set = {
      acceptedAt: new Date(),
      acceptedBy: actor?.id || q.clientName || null,
      acceptedByRole: 'client',
    };
    // Only flip status to 'accepted' if not already approved (post-conversion).
    if (q.status !== 'approved') $set.status = 'accepted';

    const changed=await D.collection('quotes').updateOne(
      { id, acceptedAt:{$exists:false} },
      { $set, $push: { history: historyEntry } }
    );
    if(!changed.modifiedCount)return json({ok:true,alreadyAccepted:true});
    const updated = await D.collection('quotes').findOne({ id });

    // Notify the pro
    const pro = await D.collection('pro_profiles').findOne({ id: updated.proId });
    if (pro) {
      await notifyJobUser(D,pro.userId,'quote-accepted',q.id,'/pro/dashboard?tab=quotes').catch(()=>{});
      await D.collection('notifications').insertOne({
        id: uuidv4(), userId: pro.userId, type: 'quote',
        title: 'Estimate accepted',
        body: `${updated.clientName || 'Client'} accepted estimate #${updated.id.slice(0,8).toUpperCase()}`,
        link: '/pro/dashboard?tab=quotes', read: false, createdAt: new Date(),
      });
    }

    return json({ ok: true, quote: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
