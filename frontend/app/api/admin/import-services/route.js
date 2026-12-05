/**
 * POST /api/admin/import-services
 * Bulk import/upsert services (idempotent by slug).
 * Accepts a JSON array, { rows: [...] }, { csv: "<text>" }, or raw CSV body.
 * Columns/keys: name (req), industrySlug (req), slug, icon, creditCost,
 * description, displayOrder, active. Rows with an unknown industrySlug are
 * reported in `errors` and skipped (referential integrity is enforced).
 */
import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { upsertServices } from '@/lib/taxonomy';
import { rowsFromRequest } from '@/lib/csv';

export async function POST(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);

    const rows = await rowsFromRequest(req);
    if (!rows.length) return json({ error: 'no rows to import' }, 400);
    const res = await upsertServices(D, rows, { authoritative: false });

    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'services.import',
      target: { type: 'service' }, after: { received: rows.length, inserted: res.inserted, updated: res.updated },
      ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json({ ok: true, received: rows.length, ...res });
  } catch (e) { return json({ error: e.message }, 500); }
}
