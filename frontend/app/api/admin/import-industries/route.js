/**
 * POST /api/admin/import-industries
 * Bulk import/upsert industries (idempotent by slug).
 * Accepts a JSON array, { rows: [...] }, { csv: "<text>" }, or raw CSV body.
 * Columns/keys: name (req), slug, icon, description, displayOrder, active.
 * Existing rows keep their admin-set active/displayOrder; descriptive fields sync.
 */
import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { upsertIndustries } from '@/lib/taxonomy';
import { rowsFromRequest } from '@/lib/csv';

export async function POST(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);

    const rows = await rowsFromRequest(req);
    if (!rows.length) return json({ error: 'no rows to import' }, 400);
    const res = await upsertIndustries(D, rows, { authoritative: false });

    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'industries.import',
      target: { type: 'industry' }, after: { received: rows.length, inserted: res.inserted, updated: res.updated },
      ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json({ ok: true, received: rows.length, ...res });
  } catch (e) { return json({ error: e.message }, 500); }
}
