/**
 * GET /api/admin/users/export?format=csv|json
 * Exports all users (no passwords). Requires admin JWT or x-actor-id.
 */
import { db, stripPwd } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';

async function requireAdmin(req, D) {
  const user = await getUserFromRequest(req, D);
  if (user?.role === 'admin') return user;
  const actorId = req.headers.get('x-actor-id') || '';
  if (!actorId) return null;
  const u = await D.collection('users').findOne({ id: actorId });
  return u?.role === 'admin' ? u : null;
}

const EXPORT_FIELDS = ['id', 'name', 'email', 'role', 'phone', 'status', 'isModerator', 'createdAt'];

function toCSV(users) {
  const header = EXPORT_FIELDS.join(',');
  const rows = users.map(u =>
    EXPORT_FIELDS.map(k => {
      const v = u[k] ?? '';
      const str = String(v instanceof Date ? v.toISOString() : v);
      return str.includes(',') || str.includes('"') || str.includes('\n')
        ? `"${str.replace(/"/g, '""')}"`
        : str;
    }).join(',')
  );
  return [header, ...rows].join('\n');
}

export async function GET(req) {
  try {
    const D = await db();
    const admin = await requireAdmin(req, D);
    if (!admin) return new Response(JSON.stringify({ error: 'admin only' }), { status: 403, headers: { 'Content-Type': 'application/json' } });

    const { searchParams } = new URL(req.url);
    const format = (searchParams.get('format') || 'json').toLowerCase();

    const users = await D.collection('users').find({}).sort({ createdAt: -1 }).toArray();
    const clean = users.map(u => {
      const s = stripPwd(u);
      return Object.fromEntries(EXPORT_FIELDS.map(k => [k, s[k] ?? null]));
    });

    if (format === 'csv') {
      const csv = toCSV(clean);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="punchlistings-users-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    return new Response(JSON.stringify(clean, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="punchlistings-users-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}
