/**
 * GET  /api/admin/services        — list all services
 * POST /api/admin/services        — create service
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { invalidateTaxonomyCache } from '@/lib/taxonomy';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const services = await D.collection('services').find({}).sort({ displayOrder: 1, name: 1 }).toArray();
    return json(services.map(stripPwd));
  } catch (err) { return json({ error: err.message }, 500); }
}

export async function POST(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const body = await req.json();
    const { name, slug, desc, icon, creditCost, industrySlug } = body;
    if (!name || !slug) return json({ error: 'name and slug required' }, 400);
    if (!industrySlug) return json({ error: 'industrySlug is required — each service belongs to exactly one industry' }, 400);
    // Validate that the industry exists so we can't orphan services
    const cat = await D.collection('industries').findOne({ slug: industrySlug });
    if (!cat) return json({ error: `industry '${industrySlug}' not found` }, 422);
    const existing = await D.collection('services').findOne({ slug });
    if (existing) return json({ error: 'slug already exists' }, 409);
    const maxOrder = (await D.collection('services').find({ industrySlug }).sort({ displayOrder: -1 }).limit(1).toArray())[0]?.displayOrder ?? 0;
    const displayOrder = body.displayOrder != null ? parseInt(body.displayOrder, 10) : maxOrder + 1;
    const description = desc || '';
    const now = new Date();
    const svc = {
      id: uuidv4(), name: name.trim(), slug: slug.trim().toLowerCase(),
      desc: description, description, icon: icon || 'Wrench',
      creditCost: parseInt(creditCost) || 5,
      industryId: cat.id,
      industrySlug: industrySlug || null,
      displayOrder,
      active: true, createdAt: now, updatedAt: now,
    };
    await D.collection('services').insertOne(svc);
    invalidateTaxonomyCache();
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'services.create',
      target: { type: 'service', id: svc.id, name: svc.name }, ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json(stripPwd(svc));
  } catch (err) { return json({ error: err.message }, 500); }
}
