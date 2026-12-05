/**
 * POST /api/leads/expire — mark leads older than 15 days as 'expired'
 * (call periodically — safe to call multiple times, idempotent)
 */
import { db, json } from '@/lib/api-helpers';

const EXPIRE_DAYS = 15;

export async function POST(req) {
  try {
    const D = await db();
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
  } catch (err) { return json({ error: err.message }, 500); }
}

export async function GET() {
  const D = await db();
  const expiredCount = await D.collection('leads').countDocuments({ status: 'expired' });
  const activeCount  = await D.collection('leads').countDocuments({ status: { $in: ['new', 'active', 'revealed'] } });
  return json({ expiredCount, activeCount });
}
