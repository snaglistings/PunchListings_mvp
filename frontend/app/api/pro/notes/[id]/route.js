import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicLead,canSeeLead} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';

export async function PUT(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const note = await D.collection('pro_notes').findOne({ id });
    if (!note) return json({ error: 'not found' }, 404);
    if(!await ownedProfile(D,await actorFrom(req,D),note.proId))return json({error:'forbidden'},403);
    const patch = { updatedAt: new Date() };
    if (body.title !== undefined) patch.title = String(body.title).slice(0, 200);
    if (body.content !== undefined) patch.content = body.content;
    await D.collection('pro_notes').updateOne({ id }, { $set: patch });
    return json({ ok: true, note: stripPwd({ ...note, ...patch }) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const record=await D.collection('pro_notes').findOne({id});
    if(!record||!await ownedProfile(D,await actorFrom(req,D),record.proId))return json({error:'not found'},404);
    await D.collection('pro_notes').deleteOne({id,proId:record.proId});
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
