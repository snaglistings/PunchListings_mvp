import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicLead,canSeeLead} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';

// GET /api/notifications?userId=&unread=true|false&type=&limit=
export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');
    if (!userId) return json([]);

    const filter = { userId };
    const unread = searchParams.get('unread');
    if (unread === 'true') filter.read = false;
    if (unread === 'false') filter.read = true;

    const type = searchParams.get('type');
    if (type) filter.type = type;

    const limitParam = parseInt(searchParams.get('limit') || '', 10);
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 200) : 50;

    const D = await db();
    const actor=await actorFrom(req,D);
    if(!actor||actor.id!==userId)return json({error:'forbidden'},403);
    const notifs = await D.collection('notifications')
      .find(filter).sort({ createdAt: -1 }).limit(limit).toArray();
    return json(notifs.map(stripPwd));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
