/**
 * GET /api/admin/users/export?format=csv|json
 * Exports all users (no passwords). Requires admin JWT.
 */
import { db } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';

async function requireAdmin(req, D) {
  const user = await getUserFromRequest(req, D);
  return user?.role === 'admin' ? user : null;
}

const EXPORT_FIELDS = ['id', 'name', 'email', 'role', 'phone', 'status', 'isModerator', 'createdAt'];

function toCSV(users) {
  const header = EXPORT_FIELDS.join(',');
  const rows = users.map(u =>
    EXPORT_FIELDS.map(k => {
      const v = u[k] ?? '';
      let str = String(v instanceof Date ? v.toISOString() : v);
      // Neutralize spreadsheet formula triggers, including leading whitespace/control characters.
      if (/^[\s\u0000-\u001f]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r\n]/u.test(str)) str = "'"+str;
      return str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')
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
    if (!admin) return new Response(JSON.stringify({ error: 'admin only' }), { status: 403, headers: { 'Content-Type': 'application/json', 'Cache-Control':'no-store' } });

    const { searchParams } = new URL(req.url);
    const format = (searchParams.get('format') || 'json').toLowerCase();

    if(!['csv','json'].includes(format))return Response.json({error:'Invalid export format'},{status:400,headers:{'Cache-Control':'no-store'}});
    const users = await D.collection('users').find({}, {projection:{_id:0,...Object.fromEntries(EXPORT_FIELDS.map(k=>[k,1]))}}).sort({ createdAt: -1 }).toArray();
    const clean = users.map(u => {
      const s = u;
      return Object.fromEntries(EXPORT_FIELDS.map(k => [k, s[k] ?? null]));
    });

    if (format === 'csv') {
      const csv = toCSV(clean);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Disposition': `attachment; filename="punchlistings-users-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    return new Response(JSON.stringify(clean, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
          'Content-Disposition': `attachment; filename="punchlistings-users-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: 'User export failed' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Cache-Control':'no-store' } });
  }
}
