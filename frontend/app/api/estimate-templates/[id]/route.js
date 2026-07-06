import { db, json } from '@/lib/api-helpers';

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const allowed = ['name', 'description', 'lineItems', 'markup', 'tax', 'notes'];
    const upd = {};
    allowed.forEach((k) => { if (body[k] !== undefined) upd[k] = body[k]; });
    await D.collection('estimate_templates').updateOne({ id }, { $set: upd });
    const tpl = await D.collection('estimate_templates').findOne({ id }, { projection: { _id: 0 } });
    return json(tpl);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    await D.collection('estimate_templates').deleteOne({ id });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
