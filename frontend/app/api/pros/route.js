import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicJob,publicLead,canSeeLead,profilePatch,publicProfile} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd, round2, homeProScore } from '@/lib/api-helpers';
import { ZIPS, ATLANTA_CENTER } from '@/lib/zips';
import { haversineMiles } from '@/lib/mongodb';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const service = searchParams.get('service');
    const zip = searchParams.get('zip');
    const radius = parseFloat(searchParams.get('radius') || '15');
    const lat = searchParams.get('lat');
    const lng = searchParams.get('lng');
    let center = null;
    if (lat && lng) center = { lat: parseFloat(lat), lng: parseFloat(lng) };
    else if (zip && ZIPS[zip]) center = ZIPS[zip];
    else center = ATLANTA_CENTER;
    const D = await db();
    const filter = {};
    if (service) filter.services = service;
    const pros = await D.collection('pro_profiles').find(filter).toArray();

    // Fan-out fetch all industries + skills in one shot so we can enrich each pro
    // without an N+1 query. Both collections are tiny (5 + 45 docs).
    const [allCats, allSkills] = await Promise.all([
      D.collection('industries').find({}).toArray(),
      D.collection('skills').find({}).toArray(),
    ]);
    const catById   = new Map(allCats.map(c => [c.id, c]));
    const skillById = new Map(allSkills.map(s => [s.id, s]));

    const enriched = pros
      .map(p => {
        const industry = p.industryId ? catById.get(p.industryId) : null;
        const skills   = Array.isArray(p.skillIds)
          ? p.skillIds.map(sid => skillById.get(sid)).filter(Boolean)
          : [];
        return {
          ...publicProfile(p), boostedUntil:p.boostedUntil,
          // Public map pins use service-area ZIP centroids, never private home coordinates.
          ...(ZIPS[p.businessZipcode || p.zipcode || p.zip] ? {lat:ZIPS[p.businessZipcode || p.zipcode || p.zip].lat,lng:ZIPS[p.businessZipcode || p.zipcode || p.zip].lng,locationApproximate:true} : {}),
          distanceMiles: round2(haversineMiles(center.lat, center.lng, p.lat, p.lng)),
          homeProScore: homeProScore(p),
          industry: industry ? (({ _id, ...c }) => c)(industry) : null,
          skills: skills.map(({ _id, ...s }) => s),
        };
      })
      .filter(p => p.distanceMiles <= radius)
      .sort((a, b) => {
        // Boosted pros float to the top, then sort by HPS
        const aB = a.boostedUntil && new Date(a.boostedUntil) > new Date() ? 1 : 0;
        const bB = b.boostedUntil && new Date(b.boostedUntil) > new Date() ? 1 : 0;
        if (aB !== bB) return bB - aB;
        return b.homeProScore - a.homeProScore;
      });
    return json({ center, radius, count: enriched.length, pros: enriched });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
