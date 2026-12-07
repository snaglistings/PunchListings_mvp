/**
 * POST /api/leads/expire — mark leads older than 15 days as 'expired'
 * (call periodically — safe to call multiple times, idempotent)
 */
import { db, json } from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {isAdmin} from '@/lib/core-integrity.mjs';

const EXPIRE_DAYS = 15;

export async function POST(req) {
  try {
    const D = await db();
    if(!isAdmin(await getUserFromRequest(req,D)))return json({error:'forbidden'},403);
    const cutoff = new Date(Date.now() - EXPIRE_DAYS * 24 * 60 * 60 * 1000);
    const result = await D.collection('leads').updateMany(
      {
        status: { $in: ['new', 'active'] },
        createdAt: { $lt: cutoff },
        leadPurchaseHeldCount:{$in:[null,0]},
      },
      { $set: { status: 'expired', expiredAt: new Date() } }
    );
    return json({ ok: true, expired: result.modifiedCount });
  } catch (err) { return json({error:'Lead expiration unavailable'},503); }
}

export async function GET(req) {
  const D = await db();
  if(!isAdmin(await getUserFromRequest(req,D)))return json({error:'forbidden'},403);
  const expiredCount = await D.collection('leads').countDocuments({ status: 'expired' });
  const activeCount  = await D.collection('leads').countDocuments({ status: { $in: ['new', 'active', 'revealed'] } });
  return json({ expiredCount, activeCount });
}
