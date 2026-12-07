import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicJob,publicLead,canSeeLead,profilePatch,publicProfile} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';
import { getDb } from '@/lib/mongodb';
import { v4 as uuidv4 } from 'uuid';

// GET /api/jobs
// client → own jobs; pro → open jobs (+ ?skills= filter); admin → all
export async function GET(req) {
  try {
    const D = await db();
    const rawDb = await getDb();
    const user = await getUserFromRequest(req, rawDb);
    const { searchParams } = new URL(req.url);

    const filter = {};
    if (user?.role === 'client')     filter.clientId = user.id;
    else if (user?.role === 'pro')   filter.status   = 'open';
    // admin → no extra filter (sees all)
    // clientId param fallback for unauthenticated client-side fetches
    const clientIdParam = searchParams.get('clientId');
    if (!user || (!isAdmin(user)&&!['client','pro'].includes(user.role))) filter.status='open';

    // ?skills=plumbing,hvac  → $in match on skills array
    const skillsParam = searchParams.get('skills');
    if (skillsParam) {
      const skills = skillsParam.split(',').map(s => s.trim()).filter(Boolean);
      if (skills.length) filter.skills = { $in: skills };
    }

    const jobs = await D.collection('jobs').find(filter).sort({ createdAt: -1 }).limit(100).toArray();
    return json(jobs.map(j=>isAdmin(user)||ownsJob(user,j)?stripPwd(j):publicJob(j)));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

// POST /api/jobs  — same body shape as /api/leads (reuses modal fields)
// Extra fields accepted: title, skills[], clientId
export async function POST(req) {
  try {
    const body = await req.json();
    const D = await db();
    const actor=await actorFrom(req,D);
    if(actor&&actor.role!=='client')return json({error:'forbidden'},403);
    const services = await D.collection('services').find({}).toArray();
    const svc = services.find(s => s.id === body.serviceId || s.slug === body.serviceSlug);

    const job = {
      id:          uuidv4(),
      clientId:    actor?.id || null,
      clientName:  body.clientName  || body.name || 'Anonymous',
      title:       body.title       || (svc ? svc.name : 'Home Service Job'),
      description: body.description || body.details || '',
      skills:      Array.isArray(body.skills) && body.skills.length
                     ? body.skills
                     : (body.serviceSlug ? [body.serviceSlug] : (svc ? [svc.slug] : [])),
      address:     body.address || '',
      zip:         body.zip    || '',
      budget:      body.budget || '',
      timing:      body.timing || 'Flexible',
      status:      'open',
      assignedProId: null,
      leadId:      null,
      createdAt:   new Date(),
    };
    // Record the intent in the same insert as the newly created job. The
    // independently authenticated worker recovers it after interruption.
    // Guest jobs and lead-mirror jobs are not replayed as registered-owner mail.
    await D.collection('jobs').insertOne({...job,...(actor?.role==='client'&&typeof actor.id==='string'&&actor.id?{jobPostedIntentVersion:1,jobPostedOwnerId:actor.id}:{})});
    return json({ ok: true, job: stripPwd(job) }, 201);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
