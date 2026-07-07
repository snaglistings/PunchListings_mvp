/**
 * PATCH /api/admin/services/[id]  — update service
 * DELETE /api/admin/services/[id] — soft-delete (active=false)
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { invalidateTaxonomyCache } from '@/lib/taxonomy';

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const body = await req.json();
    const current = await D.collection('services').findOne({ id });
    if (!current) return json({ error: 'service not found' }, 404);
    const allowed = ['name', 'slug', 'desc', 'icon', 'creditCost', 'industrySlug', 'active', 'displayOrder'];
    const $set = {};
    for (const k of allowed) if (body[k] !== undefined) {
      if (k === 'creditCost' || k === 'displayOrder') $set[k] = parseInt(body[k], 10) || 0;
      else $set[k] = body[k];
    }
    // keep description and desc in lock-step (both fields exist for compat)
    if ($set.desc !== undefined) $set.description = $set.desc;
    else if (body.description !== undefined) { $set.description = body.description; $set.desc = body.description; }
    // If the slug changes, enforce uniqueness and cascade the new slug to every
    // place a service is referenced BY SLUG: child skills, pro.services[], leads.
    // (serviceIds / industryId are id-based and unaffected by a rename.)
    if ($set.slug !== undefined && $set.slug !== current.slug) {
      const newSlug = String($set.slug).trim();
      if (!newSlug) return json({ error: 'slug cannot be empty' }, 400);
      if (await D.collection('services').findOne({ slug: newSlug, id: { $ne: id } }))
        return json({ error: 'slug already exists' }, 409);
      $set.slug = newSlug;
      await D.collection('skills').updateMany({ serviceId: id }, { $set: { serviceSlug: newSlug } });
      await D.collection('pro_profiles').updateMany(
        { services: current.slug },
        { $set: { 'services.$[el]': newSlug } },
        { arrayFilters: [{ el: current.slug }] },
      );
      await D.collection('leads').updateMany({ serviceSlug: current.slug }, { $set: { serviceSlug: newSlug } });
    }
    // If industrySlug is being changed (move-between), verify it exists + sync industryId
    if ($set.industrySlug !== undefined && $set.industrySlug !== current.industrySlug) {
      if (!$set.industrySlug) return json({ error: 'industrySlug is required — each service belongs to exactly one industry' }, 400);
      const cat = await D.collection('industries').findOne({ slug: $set.industrySlug });
      if (!cat) return json({ error: `industry '${$set.industrySlug}' not found` }, 422);
      $set.industryId = cat.id;
      // keep child skills' denormalised industry linkage in sync
      await D.collection('skills').updateMany({ serviceId: id }, { $set: { industrySlug: cat.slug, industryId: cat.id } });
    }
    $set.updatedAt = new Date();
    if (Object.keys($set).length === 1) return json({ error: 'no changes' }, 400);
    await D.collection('services').updateOne({ id }, { $set });
    invalidateTaxonomyCache();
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
    invalidateTaxonomyCache();
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'services.delete',
      target: { type: 'service', id }, ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json({ ok: true });
  } catch (err) { return json({ error: err.message }, 500); }
}
