import {loadCatalog,priceRule,classifyLead} from './trade-catalog.mjs';
/**
 * lib/pricing.js — Risk-based dynamic pricing for guaranteed/standard leads.
 *
 * Adjusts a service's base creditCost based on the last-30-day market signal
 * for the lead's service+ZIP combination:
 *
 *   refundRate    — fraction of revealed leads that ended in any refund
 *   conversionRate— fraction of revealed leads where the client responded
 *   demand        — count of leads in same service+zip in last 30 days
 *
 *   riskMultiplier = clamp(1 + refundRate - conversionRate*0.5 - demandBonus, 0.7, 1.6)
 *
 * High refund rate pushes price UP (pros lose more credits, so price ↑ to keep
 * platform economics whole). High conversion rate pulls price DOWN (these are
 * good leads — competition is healthy). High demand pulls slightly DOWN (more
 * supply ⇒ lower per-lead price).
 *
 * Admin overrides (collection: pricing_overrides) take absolute precedence.
 */

const MIN_MULT = 0.7;
const MAX_MULT = 1.6;
const WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Compute risk-adjusted cost for a (serviceSlug, zip) pair.
 * Cheap: 2 indexed reads + 1 aggregate (~5 ms on small DBs).
 *
 * @returns {Promise<{
 *   baseCost: number,
 *   adjustedCost: number,
 *   riskMultiplier: number,
 *   metrics: {refundRate, conversionRate, demand, revealCount, refundCount, responseCount},
 *   override: object|null,
 *   reason: string,
 * }>}
 */
export async function computeServicePricing(D, serviceSlug, zip, requiredSkillIds=[], individualPrice=null) {
  const catalog=await loadCatalog(D);
  const trade=catalog.trade(serviceSlug,true);
  const cls=classifyLead({tradeId:trade.id,requiredSkillIds},catalog);
  const settings=await D.collection('settings').findOne({id:'global'});
  const rules=await D.collection('pricing_overrides').find({active:true}).toArray();
  const authoritative=priceRule(trade,individualPrice===null?cls.requiredSkillIds:[],zip,rules,settings?.leadCost??5);
  const baseCost=authoritative.baseCost;
  // 3. Pull last-30-day market data
  const since = new Date(Date.now() - WINDOW_MS);
  const leadFilter = { createdAt: { $gte: since } };
  if (serviceSlug) leadFilter.serviceSlug = serviceSlug;
  if (zip)         leadFilter.zip = zip;
  const recentLeads = await D.collection('leads').find(leadFilter).toArray();
  const leadIds = recentLeads.map(l => l.id);

  const demand = recentLeads.length;
  const revealCount = recentLeads.reduce((s, l) => s + (l.revealedBy?.length || 0), 0);

  let refundCount = 0;
  let responseCount = 0;
  if (leadIds.length > 0) {
    refundCount = await D.collection('refund_decisions').countDocuments({
      leadId: { $in: leadIds },
      decision: { $in: ['auto_full', 'auto_partial', 'admin_full', 'admin_partial'] },
      status: 'applied',
    });
    responseCount = await D.collection('lead_engagement_logs').countDocuments({
      leadId: { $in: leadIds },
      event: 'respond',
    });
  }

  const refundRate     = revealCount > 0 ? refundCount / revealCount : 0;
  const conversionRate = revealCount > 0 ? Math.min(1, responseCount / revealCount) : 0;
  // Demand bonus: at >=30 leads in window, contribute -0.1 to multiplier
  const demandBonus    = Math.min(0.10, demand / 300);

  const raw = 1 + refundRate - (conversionRate * 0.5) - demandBonus;
  const riskMultiplier = Math.max(MIN_MULT, Math.min(MAX_MULT, raw));
  const adjustedCost = Math.max(1, Math.round(baseCost * riskMultiplier));

  const direction = adjustedCost > baseCost ? 'up' : adjustedCost < baseCost ? 'down' : 'flat';
  const reason = direction === 'flat'
    ? 'At base price'
    : direction === 'up'
      ? `Refund rate ${(refundRate * 100).toFixed(0)}% pushes price up`
      : conversionRate > 0.2
        ? `Strong conversion (${(conversionRate * 100).toFixed(0)}%) — lower risk`
        : demand >= 10
          ? `High demand (${demand} leads/30d) — lower price`
          : 'Below-base pricing';

  return {...authoritative,...(individualPrice!==null?{adjustedCost:individualPrice,reason:'Individual administrator price',ruleId:null,ruleRevision:null,override:null}:{}),riskMultiplier,recommendedCost:adjustedCost,riskReason:reason,metrics:{refundRate,conversionRate,demand,revealCount,refundCount,responseCount}};
}

/**
 * Snapshot pricing onto a freshly-created lead doc.
 * Idempotent — only sets if the lead doesn't already have creditCost.
 */
export async function applyPricingToLead(D, leadId) {
  const lead = await D.collection('leads').findOne({ id: leadId });
  if (!lead || lead.creditCost!=null || lead.pricing || (lead.revealedBy??[]).length || (lead.leadPurchaseHeldCount??0)>0) return null;
  const pricing = await computeServicePricing(D, lead.serviceSlug, lead.zip);
  await D.collection('leads').updateOne(
    { _id:lead._id,id:leadId,creditCost:null,pricing:{$exists:false},revealedBy:lead.revealedBy??{$exists:false},leadPurchaseHeldCount:lead.leadPurchaseHeldCount??{$exists:false} },
    { $set: { creditCost: pricing.adjustedCost, basePrice: pricing.baseCost, priceReason: pricing.reason } }
  );
  return pricing;
}
