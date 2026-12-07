import {loadCatalog,validCost,CatalogError} from '@/lib/trade-catalog.mjs';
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
  } catch (err) { return json({error:err instanceof CatalogError?err.message:'Pricing unavailable'},err instanceof CatalogError?422:503); }
}

export async function POST(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);

    const body = await req.json();
    const { serviceSlug = null, skillId = null, zip = null, creditCost, note = '', remove = false } = body;
    const catalog=await loadCatalog(D),trade=catalog.trade(body.tradeId??serviceSlug,true);
    if(serviceSlug&&serviceSlug!==trade.slug)return json({error:'Conflicting trade identifier'},422);
    if(skillId&&catalog.skill(skillId).tradeId!==trade.id)return json({error:'Skill does not belong to trade'},422);
    if(zip!==null&&!/^\d{5}$/.test(zip))return json({error:'Invalid ZIP'},422);
    if (!remove && !validCost(creditCost)) {
      return json({ error: 'creditCost must be a positive number' }, 400);
    }

    const filter = { $or:[{tradeId:trade.id},{tradeId:null,serviceSlug:trade.slug}],skillId,zip:zip||null };

    const matches=await D.collection('pricing_overrides').find({...filter,active:true}).limit(2).toArray();
    if(matches.length>1)return json({error:'Duplicate pricing rules require reconciliation'},409);
    const existing=matches[0];
    if(remove){if(!existing)return json({ok:true,removed:false});const r=await D.collection('pricing_overrides').updateOne({_id:existing._id,id:existing.id,revision:existing.revision??null,active:true},{$set:{active:false,removedAt:new Date(),removedBy:actor.id},$inc:{revision:1}});if(r.matchedCount!==1)return json({error:'Pricing changed; reload'},409);await logAudit(D,{actorId:actor.id,actorRole:actor.role,action:'pricing.override.remove',target:{type:'pricing',id:existing.id},ip:ipFromReq(req)});return json({ok:true,removed:true});}
    if (existing) {
      const written=await D.collection('pricing_overrides').updateOne(
        { _id:existing._id,id:existing.id,revision:existing.revision??null,active:true },
        { $set: { creditCost, note, tradeId:trade.id,serviceSlug:trade.slug,skillId,updatedAt: new Date(), adminId: actor.id },$inc:{revision:1} }
      );
      if(written.matchedCount!==1)return json({error:'Pricing changed; reload'},409);
      await logAudit(D, { actorId: actor.id, actorRole: actor.role, action: 'pricing.override.update', target: { type: 'pricing', id: existing.id }, before: { creditCost: existing.creditCost }, after: { creditCost }, ip: ipFromReq(req) });
      return json({ ok: true, updated: true, id: existing.id });
    }

    const doc = {
      id: uuidv4(),
      tradeId:trade.id,skillId,revision:1,serviceSlug:trade.slug,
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
  } catch (err) { return json({error:err instanceof CatalogError?err.message:'Pricing unavailable'},err instanceof CatalogError?422:503); }
}
