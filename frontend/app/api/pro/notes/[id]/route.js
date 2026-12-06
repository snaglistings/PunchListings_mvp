import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {ownedNoteProfile} from '@/lib/note-ownership.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';

export async function PUT(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const note = await D.collection('pro_notes').findOne({ id });
    if (!note) return json({ error: 'not found' }, 404);
    if (!await ownedNoteProfile(D, await actorFrom(req,D), note.proId)) return json({error:'forbidden'},403);
    const duplicate = await D.collection('pro_notes').findOne({id, _id: {$ne: note._id}});
    if (duplicate) return json({error:'ambiguous note identifier'},409);
    const patch = { updatedAt: new Date() };
    if (body.title !== undefined) patch.title = String(body.title).slice(0, 200);
    if (body.content !== undefined) patch.content = body.content;
    const result = await D.collection('pro_notes').updateOne(
      { _id: note._id, id, proId: note.proId }, { $set: patch }
    );
    if (!result.matchedCount) return json({ error: 'not found' }, 404);
    return json({ ok: true, note: stripPwd({ ...note, ...patch }) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const record = await D.collection('pro_notes').findOne({ id });
    if (!record || !await ownedNoteProfile(D, await actorFrom(req,D), record.proId)) return json({error:'not found'},404);
    const duplicate = await D.collection('pro_notes').findOne({id, _id: {$ne: record._id}});
    if (duplicate) return json({error:'ambiguous note identifier'},409);
    const result = await D.collection('pro_notes').deleteOne({ _id: record._id, id, proId: record.proId });
    if (!result.deletedCount) return json({ error: 'not found' }, 404);
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
