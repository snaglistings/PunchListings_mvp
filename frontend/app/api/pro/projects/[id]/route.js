import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {ownedNoteProfile as ownedPrivateProfile} from '@/lib/note-ownership.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';

export async function PUT(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const proj = await D.collection('pro_projects').findOne({ id });
    if (!proj) return json({ error: 'not found' }, 404);
    if(!proj._id || !await ownedPrivateProfile(D,await actorFrom(req,D),proj.proId))return json({error:'forbidden'},403);
    if(await D.collection('pro_projects').findOne({id,_id:{$ne:proj._id}}))return json({error:'ambiguous project identifier'},409);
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
    const result = await D.collection('pro_projects').updateOne({_id:proj._id,id,proId:proj.proId},{ $set: patch });
    if(!result.matchedCount)return json({error:'not found'},404);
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
    if(!record||!record._id||!await ownedPrivateProfile(D,await actorFrom(req,D),record.proId))return json({error:'not found'},404);
    if(await D.collection('pro_projects').findOne({id,_id:{$ne:record._id}}))return json({error:'ambiguous project identifier'},409);
    const result = await D.collection('pro_projects').deleteOne({_id:record._id,id,proId:record.proId});
    if(!result.deletedCount)return json({error:'not found'},404);
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
