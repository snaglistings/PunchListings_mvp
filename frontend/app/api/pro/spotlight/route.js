import { db, json, homeProScore } from '@/lib/api-helpers';
import {requireAdminOrSubAdmin} from '@/lib/rbac';
import {receiptWorkerAuthorized} from '@/lib/payment-receipt-email.mjs';

const SPOTLIGHT_TTL_MS = 7 * 86400000; // 7 days

async function computeSpotlight(D,persist=false) {
  const services = await D.collection('services').find({}).toArray();
  const spotlight = [];

  for (const svc of services) {
    const pros = await D.collection('pro_profiles')
      .find({ services: svc.slug })
      .toArray();
    if (!pros.length) continue;

    const scored = pros.map(p => ({
      pro: p,
      score: homeProScore(p),
      boosted: !!(p.boostedUntil && new Date(p.boostedUntil) > new Date()),
    })).sort((a, b) => {
      if (a.boosted !== b.boosted) return a.boosted ? -1 : 1;
      return b.score - a.score;
    });

    const winner = scored[0]?.pro;
    if (winner) {
      spotlight.push({
        serviceSlug: svc.slug,
        serviceName: svc.name,
        proId: winner.id,
        businessName: winner.businessName,
        avatarUrl: winner.avatarUrl,
        rating: winner.rating,
        score: homeProScore(winner),
        expiresAt: new Date(Date.now() + SPOTLIGHT_TTL_MS),
      });
    }
  }

  if(persist)await D.collection('settings').updateOne(
    { id: 'global' },
    { $set: { spotlight, spotlightUpdatedAt: new Date() } },
    { upsert: true }
  );
  return spotlight;
}

// GET /api/pro/spotlight — returns current weekly spotlight per industry.
// Self-healing: regenerates if missing or older than 7 days, so the feature
// works even if the weekly cron has not fired yet.
export async function GET() {
  try {
    const D = await db();
    const settings = await D.collection('settings').findOne(
      { id: 'global' },
      { projection: { _id: 0, spotlight: 1, spotlightUpdatedAt: 1 } }
    );
    const stale =
      !settings?.spotlight?.length ||
      !settings?.spotlightUpdatedAt ||
      Date.now() - new Date(settings.spotlightUpdatedAt).getTime() > SPOTLIGHT_TTL_MS;

    if (stale) {
      const spotlight = await computeSpotlight(D);
      return json({ spotlight, updatedAt: new Date(), regenerated: true });
    }
    return json({ spotlight: settings.spotlight, updatedAt: settings.spotlightUpdatedAt });
  } catch (err) {
    return json({ error: 'Spotlight unavailable' }, 500);
  }
}

// POST /api/pro/spotlight — force (re)compute. Called by weekly cron (FastAPI APScheduler) or admin.
export async function POST(req) {
  try {
    const D=await db();
    if(!receiptWorkerAuthorized(req.headers.get('authorization'),process.env.SPOTLIGHT_SCHEDULER_SECRET)&&!await requireAdminOrSubAdmin(req,D))return json({error:'forbidden'},403);
    const spotlight = await computeSpotlight(D,true);
    return json({ ok: true, count: spotlight.length, spotlight });
  } catch (err) {
    return json({ error: 'Spotlight unavailable' }, 500);
  }
}
