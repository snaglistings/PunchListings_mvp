import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicJob,publicLead,canSeeLead,profilePatch,publicProfile} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';
import { getDb } from '@/lib/mongodb';
import { sendEmail } from '@/lib/email';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const job = await D.collection('jobs').findOne({ id });
    if (!job) return json({ error: 'not found' }, 404);
    const actor=await actorFrom(req,D);
    if(isAdmin(actor)||ownsJob(actor,job)||(job.assignedProId&&await ownedProfile(D,actor,job.assignedProId)))return json(stripPwd(job));
    return job.status==='open'?json(publicJob(job)):json({error:'not found'},404);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

const HIRE_STATUSES = new Set(['accepted', 'hired']);

// PATCH /api/jobs/[id]  body: { status, proId? }
export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const { status, proId } = body;
    if (!status) return json({ error: 'status required' }, 400);

    const D = await db();
    const rawDb = await getDb();

    const job = await D.collection('jobs').findOne({ id });
    if (!job) return json({ error: 'job not found' }, 404);

    if(!ownsJob(await actorFrom(req,D),job))return json({error:'forbidden'},403);
    if(!['accepted','hired','completed','cancelled','open','assigned'].includes(status))return json({error:'invalid status'},400);
    if(proId&&(typeof proId!=='string'||!await D.collection('pro_profiles').findOne({id:proId})))return json({error:'invalid professional'},400);
    const patch = { status };
    if (proId) patch.assignedProId = proId;
    if (status === 'completed') patch.completedAt = new Date();
    if (status === 'cancelled') patch.cancelledAt = new Date();
    await D.collection('jobs').updateOne({ id }, { $set: patch });

    // ── Hire event ────────────────────────────────────────────────────────
    if (HIRE_STATUSES.has(status)) {
      const resolvedProId = proId || job.assignedProId;
      const pro       = resolvedProId ? await D.collection('pro_profiles').findOne({ id: resolvedProId }) : null;
      const proUser   = pro           ? await rawDb.collection('users').findOne({ id: pro.userId })       : null;
      const clientUser = job.clientId ? await rawDb.collection('users').findOne({ id: job.clientId })    : null;

      const notifs = [];

      // → pro: "You've Been Hired!"
      if (pro) {
        notifs.push({
          id: uuidv4(), userId: pro.userId, type: 'hired',
          title: "You've Been Hired!",
          body:  `${job.clientName} ${status === 'hired' ? 'hired' : 'accepted'} you for "${job.title}"`,
          link:  '/pro/dashboard?tab=leads', read: false, createdAt: new Date(),
        });
        if(proUser?.email)await sendEmail({
          to: proUser.email,
          subject: "You've Been Hired on Punchlistings!",
          body:    `Hi ${pro.ownerName || 'Pro'},\n\nGreat news — ${job.clientName} selected you for "${job.title}".\n\nLog in to get started.\n\n– Punchlistings`,
        }).catch(() => {});
      }

      // → client: job accepted
      if (job.clientId) {
        notifs.push({
          id: uuidv4(), userId: job.clientId, type: 'job_accepted',
          title: 'Your job has been accepted',
          body:  `${pro?.businessName || 'A pro'} accepted "${job.title}"`,
          link:  '/client/dashboard?tab=jobs', read: false, createdAt: new Date(),
        });
        if(clientUser?.email)await sendEmail({
          to: clientUser.email,
          subject: `Job Accepted — ${job.title}`,
          body:    `Hi ${job.clientName},\n\n${pro?.businessName || 'A pro'} accepted your job "${job.title}".\n\nLog in to chat and coordinate.\n\n– Punchlistings`,
        }).catch(() => {});
      }

      if (notifs.length) await D.collection('notifications').insertMany(notifs);
    }

    const updated = await D.collection('jobs').findOne({ id });
    return json({ ok: true, job: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

// DELETE /api/jobs/[id]  — client cancels an open/assigned job
export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const rawDb = await getDb();
    const job = await D.collection('jobs').findOne({ id });
    if (!job) return json({ error: 'job not found' }, 404);
    if(!ownsJob(await actorFrom(req,D),job))return json({error:'forbidden'},403);
    if (['completed', 'cancelled'].includes(job.status)) {
      return json({ error: `cannot cancel a ${job.status} job` }, 400);
    }

    await D.collection('jobs').updateOne(
      { id },
      { $set: { status: 'cancelled', cancelledAt: new Date() } }
    );

    // Notify assigned pro (if any)
    const notifs = [];
    if (job.assignedProId) {
      const pro = await D.collection('pro_profiles').findOne({ id: job.assignedProId });
      if (pro) {
        notifs.push({
          id: uuidv4(), userId: pro.userId, type: 'job_cancelled',
          title: 'Job cancelled',
          body: `${job.clientName || 'Client'} cancelled "${job.title}"`,
          link: '/pro/dashboard?tab=leads', read: false, createdAt: new Date(),
        });
        const proUser = await rawDb.collection('users').findOne({ id: pro.userId });
        if(proUser?.email)await sendEmail({
          to: proUser.email,
          subject: `Job Cancelled — ${job.title}`,
          body: `Hi ${pro.ownerName || 'Pro'},\n\n${job.clientName || 'The client'} cancelled the job "${job.title}".\n\n– Punchlistings`,
        }).catch(() => {});
      }
    }
    if (notifs.length) await D.collection('notifications').insertMany(notifs);

    const updated = await D.collection('jobs').findOne({ id });
    return json({ ok: true, job: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
