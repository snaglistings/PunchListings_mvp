import { db, json } from '@/lib/api-helpers';
import { ZIPS } from '@/lib/zips';
import {getUserFromRequest} from '@/lib/jwt';
import {ownedProfile} from '@/lib/core-integrity.mjs';

// GET /api/map/jobs?proId=&clientId=&radius=15&skills=plumbing,hvac
// location_locked=true → coarse (stable ±~1 mi noise); false → exact zip centroid
export async function GET(req) {
  try {
    const D = await db();
    const { searchParams } = new URL(req.url);
    const actor = await getUserFromRequest(req,D);
    const requestedPro = searchParams.get('proId');
    const requestedClient = searchParams.get('clientId');
    const pro = actor?.role==='pro' ? await ownedProfile(D,actor,requestedPro||actor.id) : null;
    const proId = pro?.id||null;
    const clientId = actor?.role==='client'&&(!requestedClient||requestedClient===actor.id)?actor.id:null;
    const skillsP  = searchParams.get('skills');
    const skills   = skillsP ? skillsP.split(',').map(s => s.trim()).filter(Boolean) : [];

    const filter = { status: 'open' };
    if (skills.length) filter.skills = { $in: skills };

    const jobs = await D.collection('jobs').find(filter).sort({ createdAt: -1 }).limit(200).toArray();

    // Caller-supplied identifiers never grant access. Duplicate logical
    // records cannot establish unique ownership, assignment or purchase.
    const out = (await Promise.all(jobs.map(async ({ _id, ...j }) => {
      let unlocked = false;
      if (_id!=null && typeof j.id==='string' && j.id.length>0 && (clientId||proId)) {
        const ownJob = !!clientId && j.clientId===clientId;
        let proAccess = !!proId && j.assignedProId===proId;
        if(!proAccess&&proId&&typeof j.leadId==='string'&&j.leadId.length>0){
          const lead=await D.collection('leads').findOne({id:j.leadId});
          const duplicate=lead?await D.collection('leads').findOne({id:j.leadId,_id:{$ne:lead._id}}):null;
          proAccess=!!lead&&lead._id!=null&&!duplicate&&Array.isArray(lead.revealedBy)&&lead.revealedBy.includes(proId);
        }
        if(ownJob||proAccess){
          const duplicate=await D.collection('jobs').findOne({id:j.id,_id:{$ne:_id}});
          unlocked=!duplicate;
        }
      }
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
    }))).filter(Boolean);

    return json(out);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
