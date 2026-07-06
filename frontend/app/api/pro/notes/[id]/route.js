import { db, json, stripPwd } from '@/lib/api-helpers';

export async function PUT(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const note = await D.collection('pro_notes').findOne({ id });
    if (!note) return json({ error: 'not found' }, 404);
    const patch = { updatedAt: new Date() };
    if (body.title !== undefined) patch.title = String(body.title).slice(0, 200);
    if (body.content !== undefined) patch.content = body.content;
    await D.collection('pro_notes').updateOne({ id }, { $set: patch });
    return json({ ok: true, note: stripPwd({ ...note, ...patch }) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(_req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    await D.collection('pro_notes').deleteOne({ id });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
