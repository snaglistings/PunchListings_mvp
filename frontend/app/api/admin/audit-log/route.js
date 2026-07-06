/**
 * GET /api/admin/audit-log
 *   ?action=&actorId=&limit=100
 */
import { db, json } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';

async function requireAdmin(req, D) {
  const user = await getUserFromRequest(req, D);
  return user?.role === 'admin' ? user : null;
}

export async function GET(req) {
  try {
    const D = await db();
    if (!await requireAdmin(req, D)) return json({ error: 'admin only' }, 403);

    const { searchParams } = new URL(req.url);
    const filter = {};
    if (searchParams.get('action')) filter.action = searchParams.get('action');
    if (searchParams.get('actorId')) filter.actorId = searchParams.get('actorId');
    const limit = Math.min(500, Math.max(1, parseInt(searchParams.get('limit') || '100', 10)));

    const docs = await D.collection('audit_logs').find(filter).sort({ at: -1 }).limit(limit).toArray();
    return json(docs.map(({ _id, ...d }) => d));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
