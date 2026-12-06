import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicLead,canSeeLead} from '@/lib/core-integrity.mjs';
import { db, json } from '@/lib/api-helpers';

export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const D = await db();
    const actor = await actorFrom(req,D);
    if (!actor) return json({error:'unauthorized'},401);
    if (body.userId !== undefined && body.userId !== actor.id) return json({error:'forbidden'},403);
    await D.collection('notifications').updateMany({userId:actor.id}, {$set:{read:true}});
    return json({ok:true});
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
