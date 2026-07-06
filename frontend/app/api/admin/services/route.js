/**
 * GET  /api/admin/services        — list all services
 * POST /api/admin/services        — create service
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const services = await D.collection('services').find({}).sort({ name: 1 }).toArray();
    return json(services.map(stripPwd));
  } catch (err) { return json({ error: err.message }, 500); }
}

export async function POST(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const body = await req.json();
    const { name, slug, desc, icon, creditCost, categorySlug } = body;
    if (!name || !slug) return json({ error: 'name and slug required' }, 400);
    if (!categorySlug) return json({ error: 'categorySlug is required — each service belongs to exactly one category' }, 400);
    // Validate that the category exists so we can't orphan services
    const cat = await D.collection('categories').findOne({ slug: categorySlug });
    if (!cat) return json({ error: `category '${categorySlug}' not found` }, 422);
    const existing = await D.collection('services').findOne({ slug });
    if (existing) return json({ error: 'slug already exists' }, 409);
    const svc = {
      id: uuidv4(), name: name.trim(), slug: slug.trim().toLowerCase(),
      desc: desc || '', icon: icon || 'Wrench',
      creditCost: parseInt(creditCost) || 5,
      categorySlug: categorySlug || null,
      active: true, createdAt: new Date(),
    };
    await D.collection('services').insertOne(svc);
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'services.create',
      target: { type: 'service', id: svc.id, name: svc.name }, ip: ipFromReq(req), ua: req.headers.get('user-agent') });
    return json(stripPwd(svc));
  } catch (err) { return json({ error: err.message }, 500); }
}
