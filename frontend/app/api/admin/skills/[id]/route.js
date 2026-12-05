/**
 * PATCH  /api/admin/skills/[id]        — update (name, slug, serviceSlug=move,
 *                                         displayOrder, active)
 * DELETE /api/admin/skills/[id]        — soft-delete (active=false);
 *                                         ?hard=1 permanently removes + cleans pro_skills
 *
 * Auth: admin/subAdmin (cookie or Bearer).
 */
import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { invalidateTaxonomyCache } from '@/lib/taxonomy';

const strip = ({ _id, ...rest }) => rest;

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const current = await D.collection('skills').findOne({ id });
    if (!current) return json({ error: 'skill not found' }, 404);
    const body = await req.json();

    const $set = { updatedAt: new Date() };
    if (body.name !== undefined) {
      $set.name = String(body.name).trim();
      $set.searchableName = $set.name.toLowerCase();
    }
    if (body.active !== undefined) $set.active = !!body.active;
    if (body.displayOrder !== undefined) $set.displayOrder = parseInt(body.displayOrder, 10) || 0;

    if (body.slug !== undefined && body.slug !== current.slug) {
      const slug = String(body.slug).trim();
      if (!slug) return json({ error: 'slug cannot be empty' }, 400);
      if (await D.collection('skills').findOne({ slug, id: { $ne: id } }))
        return json({ error: 'slug already exists' }, 409);
      $set.slug = slug;
    }

    // move-between: change the parent service
    if (body.serviceSlug !== undefined && body.serviceSlug !== current.serviceSlug) {
      const svc = await D.collection('services').findOne({ slug: body.serviceSlug });
      if (!svc) return json({ error: `service '${body.serviceSlug}' not found` }, 422);
      $set.serviceSlug = svc.slug;
      $set.serviceId = svc.id;
      $set.industrySlug = svc.industrySlug;
      $set.industryId = svc.industryId ?? null;
    }

    if (Object.keys($set).length === 1) return json({ error: 'no changes' }, 400);
    await D.collection('skills').updateOne({ id }, { $set });
    invalidateTaxonomyCache();
    const skill = await D.collection('skills').findOne({ id });
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'skills.update',
      target: { type: 'skill', id }, after: $set, ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json(strip(skill));
  } catch (e) { return json({ error: e.message }, 500); }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const hard = new URL(req.url).searchParams.get('hard') === '1';

    if (hard) {
      await D.collection('skills').deleteOne({ id });
      await D.collection('pro_skills').deleteMany({ skillId: id }).catch(() => {});
      // scrub the id from every pro's denormalised skillIds array so no profile
      // keeps a dangling reference to a skill that no longer exists
      await D.collection('pro_profiles').updateMany({ skillIds: id }, { $pull: { skillIds: id } }).catch(() => {});
    } else {
      await D.collection('skills').updateOne({ id }, { $set: { active: false, deletedAt: new Date(), updatedAt: new Date() } });
    }
    invalidateTaxonomyCache();
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: hard ? 'skills.delete.hard' : 'skills.delete',
      target: { type: 'skill', id }, ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json({ ok: true });
  } catch (e) { return json({ error: e.message }, 500); }
}
