import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicLead,canSeeLead} from '@/lib/core-integrity.mjs';
import { db, json } from '@/lib/api-helpers';

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const actor=await actorFrom(req,D);
    if(!actor)return json({error:'unauthorized'},401);
    await D.collection('notifications').updateOne({ id,userId:actor.id }, { $set: { read: true } });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
