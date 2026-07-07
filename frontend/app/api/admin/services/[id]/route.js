/**
 * PATCH /api/admin/services/[id]  — update service
 * DELETE /api/admin/services/[id] — soft-delete (active=false)
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const body = await req.json();
    const allowed = ['name', 'slug', 'desc', 'icon', 'creditCost', 'industrySlug', 'active'];
    const $set = {};
    for (const k of allowed) if (body[k] !== undefined) {
      $set[k] = k === 'creditCost' ? parseInt(body[k]) : body[k];
    }
    // If industrySlug is being changed, verify it exists
    if ($set.industrySlug !== undefined) {
      if (!$set.industrySlug) return json({ error: 'industrySlug is required — each service belongs to exactly one industry' }, 400);
      const cat = await D.collection('industries').findOne({ slug: $set.industrySlug });
      if (!cat) return json({ error: `industry '${$set.industrySlug}' not found` }, 422);
    }
    $set.updatedAt = new Date();
    if (Object.keys($set).length === 1) return json({ error: 'no changes' }, 400);
    await D.collection('services').updateOne({ id }, { $set });
    const svc = await D.collection('services').findOne({ id });
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'services.update',
      target: { type: 'service', id }, after: $set, ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json(stripPwd(svc));
  } catch (err) { return json({ error: err.message }, 500); }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    await D.collection('services').updateOne({ id }, { $set: { active: false, deletedAt: new Date() } });
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'services.delete',
      target: { type: 'service', id }, ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json({ ok: true });
  } catch (err) { return json({ error: err.message }, 500); }
}
