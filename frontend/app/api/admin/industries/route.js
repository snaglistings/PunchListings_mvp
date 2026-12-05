/**
 * Admin Industries manager
 *   GET    /api/admin/industries       — list all (incl. inactive), ordered
 *   POST   /api/admin/industries       — create
 *   PUT    /api/admin/industries       — update (body: { id, ...fields })
 *   DELETE /api/admin/industries?id=…  — delete (blocked if active services use it)
 *
 * Supports name, slug, icon, description/desc, displayOrder, active.
 * Auth accepts the admin session cookie or a Bearer token (admin/subAdmin).
 */
import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { invalidateTaxonomyCache, slugify } from '@/lib/taxonomy';
import { v4 as uuidv4 } from 'uuid';

const strip = ({ _id, ...rest }) => rest;

export async function GET(req) {
  try {
    const D = await db();
    if (!(await requireAdminOrSubAdmin(req, D))) return json({ error: 'forbidden' }, 403);
    const rows = await D.collection('industries').find({})
      .sort({ displayOrder: 1, order: 1, name: 1 }).toArray();
    return json(rows.map(strip));
  } catch (e) { return json({ error: e.message }, 500); }
}

export async function POST(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const body = await req.json();
    const name = (body.name || '').trim();
    const slug = (body.slug || slugify(name)).trim();
    if (!name || !slug) return json({ error: 'name and slug required' }, 400);
    if (await D.collection('industries').findOne({ slug }))
      return json({ error: 'Slug already exists' }, 409);

    const description = body.description ?? body.desc ?? '';
    const maxOrder = (await D.collection('industries').find({}).sort({ displayOrder: -1 }).limit(1).toArray())[0]?.displayOrder ?? 0;
    const displayOrder = body.displayOrder != null ? parseInt(body.displayOrder, 10) : maxOrder + 1;
    const now = new Date();
    const cat = {
      id: uuidv4(), name, slug, icon: body.icon || 'Grid',
      description, desc: description,
      displayOrder, order: displayOrder,
      active: body.active !== undefined ? !!body.active : true,
      createdAt: now, updatedAt: now,
    };
    await D.collection('industries').insertOne(cat);
    invalidateTaxonomyCache();
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'industries.create',
      target: { type: 'industry', id: cat.id, name: cat.name }, ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json({ ok: true, industry: strip(cat) });
  } catch (e) { return json({ error: e.message }, 500); }
}

export async function PUT(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const body = await req.json();
    const { id } = body;
    if (!id) return json({ error: 'id required' }, 400);

    const current = await D.collection('industries').findOne({ id });
    if (!current) return json({ error: 'industry not found' }, 404);

    const $set = { updatedAt: new Date() };
    if (body.name !== undefined) $set.name = String(body.name).trim();
    if (body.icon !== undefined) $set.icon = body.icon || 'Grid';
    if (body.description !== undefined || body.desc !== undefined) {
      const d = body.description ?? body.desc ?? '';
      $set.description = d; $set.desc = d;
    }
    if (body.active !== undefined) $set.active = !!body.active;
    if (body.displayOrder !== undefined) {
      $set.displayOrder = parseInt(body.displayOrder, 10) || 0;
      $set.order = $set.displayOrder;
    }
    if (body.slug !== undefined && body.slug !== current.slug) {
      const slug = String(body.slug).trim();
      if (await D.collection('industries').findOne({ slug, id: { $ne: id } }))
        return json({ error: 'Slug already exists' }, 409);
      $set.slug = slug;
      // keep child services/skills denormalised industrySlug in sync
      await D.collection('services').updateMany({ industrySlug: current.slug }, { $set: { industrySlug: slug } });
      await D.collection('skills').updateMany({ industrySlug: current.slug }, { $set: { industrySlug: slug } });
    }

    await D.collection('industries').updateOne({ id }, { $set });
    invalidateTaxonomyCache();
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'industries.update',
      target: { type: 'industry', id }, after: $set, ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json({ ok: true });
  } catch (e) { return json({ error: e.message }, 500); }
}

export async function DELETE(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return json({ error: 'id required' }, 400);
    const cat = await D.collection('industries').findOne({ id });
    if (!cat) return json({ error: 'industry not found' }, 404);

    const activeServices = await D.collection('services').countDocuments({ industrySlug: cat.slug, active: { $ne: false } });
    if (activeServices > 0)
      return json({ error: `${activeServices} active service(s) still belong to this industry. Move or deactivate them first, or deactivate this industry instead.` }, 409);

    await D.collection('industries').deleteOne({ id });
    invalidateTaxonomyCache();
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'industries.delete',
      target: { type: 'industry', id, name: cat.name }, ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json({ ok: true });
  } catch (e) { return json({ error: e.message }, 500); }
}
