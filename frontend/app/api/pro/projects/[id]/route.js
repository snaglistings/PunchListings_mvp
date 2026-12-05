import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicLead,canSeeLead} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';

export async function PUT(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const proj = await D.collection('pro_projects').findOne({ id });
    if (!proj) return json({ error: 'not found' }, 404);
    if(!await ownedProfile(D,await actorFrom(req,D),proj.proId))return json({error:'forbidden'},403);
    const patch = { updatedAt: new Date() };
    if (body.title !== undefined) patch.title = String(body.title).slice(0, 120);
    if (body.description !== undefined) patch.description = body.description;
    if (body.budget !== undefined) patch.budget = body.budget;
    if (body.actualPrice !== undefined) patch.actualPrice = body.actualPrice;
    if (body.date !== undefined) patch.date = new Date(body.date);
    if (body.address !== undefined) patch.address = body.address;
    if (body.images !== undefined) {
      patch.images = (body.images || []).slice(0, 8).map(img => ({
        url: img.url || '',
        before: !!img.before,
        after: !!img.after,
        title: img.title || '',
        date: img.date ? new Date(img.date) : null,
        description: img.description || '',
      }));
    }
    await D.collection('pro_projects').updateOne({ id }, { $set: patch });
    return json({ ok: true, project: stripPwd({ ...proj, ...patch }) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const record=await D.collection('pro_projects').findOne({id});
    if(!record||!await ownedProfile(D,await actorFrom(req,D),record.proId))return json({error:'not found'},404);
    await D.collection('pro_projects').deleteOne({id,proId:record.proId});
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
