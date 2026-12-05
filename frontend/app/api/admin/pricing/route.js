/**
 * GET  /api/admin/pricing            — risk-pricing matrix across services × top ZIPs
 * POST /api/admin/pricing/override   — set/clear a manual price override
 *
 * Override doc: { id, serviceSlug, zip, creditCost, note, adminId, active, createdAt }
 *               (serviceSlug or zip may be null — null acts as wildcard)
 */
import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { computeServicePricing } from '@/lib/pricing';
import { logAudit, ipFromReq } from '@/lib/audit';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);

    const { searchParams } = new URL(req.url);
    const topNZips = Math.min(20, parseInt(searchParams.get('zips') || '10', 10));

    // Top ZIPs by lead volume in last 30 days
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const topZipsAgg = await D.collection('leads').aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: '$zip', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: topNZips },
    ]).toArray();
    const zips = topZipsAgg.map(z => z._id).filter(Boolean);

    const services = await D.collection('services').find({ active: { $ne: false } }).toArray();
    const overrides = await D.collection('pricing_overrides').find({ active: true }).toArray();

    // Compute pricing matrix — also include a "service-only" row (zip=null)
    const matrix = [];
    for (const svc of services) {
      const row = {
        serviceSlug: svc.slug,
        serviceName: svc.name,
        baseCost:    svc.creditCost ?? 5,
        cells:       [],
      };
      // global (no zip)
      const globalP = await computeServicePricing(D, svc.slug, null);
      row.cells.push({ zip: null, ...globalP });
      // per top ZIP
      for (const zip of zips) {
        const p = await computeServicePricing(D, svc.slug, zip);
        row.cells.push({ zip, ...p });
      }
      matrix.push(row);
    }

    return json({
      zips,
      matrix,
      overrides: overrides.map(({ _id, ...o }) => o),
      generatedAt: new Date().toISOString(),
    });
  } catch (err) { return json({ error: err.message }, 500); }
}

export async function POST(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);

    const body = await req.json();
    const { serviceSlug = null, zip = null, creditCost, note = '', remove = false } = body;
    if (!remove && (typeof creditCost !== 'number' || creditCost < 1)) {
      return json({ error: 'creditCost must be a positive number' }, 400);
    }

    const filter = { serviceSlug: serviceSlug || null, zip: zip || null };

    if (remove) {
      await D.collection('pricing_overrides').updateMany(filter, { $set: { active: false, removedAt: new Date(), removedBy: actor.id } });
      await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'pricing.override.remove', target: { type: 'pricing', ...filter }, ip: ipFromReq(req) });
      return json({ ok: true, removed: true });
    }

    const existing = await D.collection('pricing_overrides').findOne({ ...filter, active: true });
    if (existing) {
      await D.collection('pricing_overrides').updateOne(
        { id: existing.id },
        { $set: { creditCost, note, updatedAt: new Date(), adminId: actor.id } }
      );
      await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'pricing.override.update', target: { type: 'pricing', id: existing.id }, before: { creditCost: existing.creditCost }, after: { creditCost }, ip: ipFromReq(req) });
      return json({ ok: true, updated: true, id: existing.id });
    }

    const doc = {
      id: uuidv4(),
      serviceSlug: serviceSlug || null,
      zip:         zip || null,
      creditCost,
      note,
      active:      true,
      adminId:     actor.id,
      createdAt:   new Date(),
    };
    await D.collection('pricing_overrides').insertOne(doc);
    await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'pricing.override.create', target: { type: 'pricing', id: doc.id }, after: doc, ip: ipFromReq(req) });
    return json({ ok: true, created: true, id: doc.id });
  } catch (err) { return json({ error: err.message }, 500); }
}
