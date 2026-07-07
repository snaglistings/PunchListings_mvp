/**
 * POST /api/admin/import-skills
 * Bulk import/upsert skills (idempotent by slug).
 * Accepts a JSON array, { rows: [...] }, { csv: "<text>" }, or raw CSV body.
 * Columns/keys: name (req), serviceSlug (req), slug, displayOrder, active.
 * Rows with an unknown serviceSlug are reported in `errors` and skipped.
 */
import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { upsertSkills } from '@/lib/taxonomy';
import { rowsFromRequest } from '@/lib/csv';

export async function POST(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);

    const rows = await rowsFromRequest(req);
    if (!rows.length) return json({ error: 'no rows to import' }, 400);
    const res = await upsertSkills(D, rows, { authoritative: false });

    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'skills.import',
      target: { type: 'skill' }, after: { received: rows.length, inserted: res.inserted, updated: res.updated },
      ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json({ ok: true, received: rows.length, ...res });
  } catch (e) { return json({ error: e.message }, 500); }
}
