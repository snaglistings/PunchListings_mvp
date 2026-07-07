/**
 * Admin Skills manager
 *   GET  /api/admin/skills                — list all (incl. inactive)
 *        ?serviceId / ?serviceSlug / ?industryId / ?industrySlug filters
 *        ?format=csv                      — export as CSV download
 *   POST /api/admin/skills                — create a skill under a service
 *
 * Auth: admin/subAdmin (cookie or Bearer).
 */
import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { invalidateTaxonomyCache, listSkills, slugify } from '@/lib/taxonomy';
import { toCsv } from '@/lib/csv';
import { v4 as uuidv4 } from 'uuid';

const strip = ({ _id, ...rest }) => rest;

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const D = await db();
    if (!(await requireAdminOrSubAdmin(req, D))) return json({ error: 'forbidden' }, 403);

    const rows = await listSkills(D, {
      serviceId: searchParams.get('serviceId') || undefined,
      serviceSlug: searchParams.get('serviceSlug') || undefined,
      industryId: searchParams.get('industryId') || undefined,
      industrySlug: searchParams.get('industrySlug') || undefined,
      activeOnly: false,
    });

    if (searchParams.get('format') === 'csv') {
      const csv = toCsv(rows, ['name', 'slug', 'serviceSlug', 'industrySlug', 'displayOrder', 'active']);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="skills-export.csv"',
        },
      });
    }
    return json(rows);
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
    const serviceSlug = (body.serviceSlug || '').trim();
    if (!name || !slug) return json({ error: 'name and slug required' }, 400);
    if (!serviceSlug) return json({ error: 'serviceSlug is required — each skill belongs to exactly one service' }, 400);

    const svc = await D.collection('services').findOne({ slug: serviceSlug });
    if (!svc) return json({ error: `service '${serviceSlug}' not found` }, 422);
    if (await D.collection('skills').findOne({ slug })) return json({ error: 'slug already exists' }, 409);

    const maxOrder = (await D.collection('skills').find({ serviceSlug }).sort({ displayOrder: -1 }).limit(1).toArray())[0]?.displayOrder ?? 0;
    const displayOrder = body.displayOrder != null ? parseInt(body.displayOrder, 10) : maxOrder + 1;
    const now = new Date();
    const skill = {
      id: uuidv4(), name, slug,
      serviceSlug, serviceId: svc.id,
      industrySlug: svc.industrySlug, industryId: svc.industryId ?? null,
      searchableName: name.toLowerCase(),
      displayOrder,
      active: body.active !== undefined ? !!body.active : true,
      createdAt: now, updatedAt: now,
    };
    await D.collection('skills').insertOne(skill);
    invalidateTaxonomyCache();
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'skills.create',
      target: { type: 'skill', id: skill.id, name: skill.name }, ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json(strip(skill));
  } catch (e) { return json({ error: e.message }, 500); }
}
