import { db, json } from '@/lib/api-helpers';
import { ZIPS } from '@/lib/zips';

// GET /api/map/jobs?proId=&clientId=&radius=15&skills=plumbing,hvac
// location_locked=true → coarse (stable ±~1 mi noise); false → exact zip centroid
export async function GET(req) {
  try {
    const D = await db();
    const { searchParams } = new URL(req.url);
    const proId    = searchParams.get('proId')    || null;
    const clientId = searchParams.get('clientId') || null;
    const skillsP  = searchParams.get('skills');
    const skills   = skillsP ? skillsP.split(',').map(s => s.trim()).filter(Boolean) : [];

    const filter = { status: 'open' };
    if (skills.length) filter.skills = { $in: skills };

    const jobs = await D.collection('jobs').find(filter).sort({ createdAt: -1 }).limit(200).toArray();

    // Build set of job IDs unlocked for this pro
    let unlockedIds = new Set();
    if (proId) {
      // directly assigned
      const assigned = await D.collection('jobs').find({ assignedProId: proId }).toArray();
      assigned.forEach(j => unlockedIds.add(j.id));
      // linked to revealed leads
      const revealedLeads = await D.collection('leads').find({ revealedBy: proId }).toArray();
      const leadIdSet = new Set(revealedLeads.map(l => l.id));
      jobs.forEach(j => { if (j.leadId && leadIdSet.has(j.leadId)) unlockedIds.add(j.id); });
    }

    const out = jobs.map(({ _id, ...j }) => {
      // Client always sees their own jobs unlocked
      const ownJob    = clientId && j.clientId === clientId;
      const unlocked  = ownJob || (proId && (unlockedIds.has(j.id) || j.clientId === proId));
      const base      = ZIPS[j.zip] || null;
      if (!base) return null;

      let lat, lng;
      if (unlocked) {
        lat = base.lat; lng = base.lng;
      } else {
        // Deterministic noise from first 2 chars of id → stable approx position
        const n1 = (j.id?.charCodeAt(0) ?? 50) % 9;  // 0..8
        const n2 = (j.id?.charCodeAt(1) ?? 50) % 9;
        lat = base.lat + (n1 - 4) * 0.009;            // ±0.036° ≈ ±2.5 mi
        lng = base.lng + (n2 - 4) * 0.009;
      }

      return {
        id:              j.id,
        title:           j.title,
        skills:          j.skills  || [],
        budget:          j.budget  || '',
        timing:          j.timing  || '',
        status:          j.status,
        zip:             j.zip,
        location_locked: !unlocked,
        lat, lng,
        createdAt:       j.createdAt,
      };
    }).filter(Boolean);

    return json(out);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
