import { db, json } from '@/lib/api-helpers';

// PUT /api/pro/templates/[id] — update
export async function PUT(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const allowed = ['name', 'kind', 'lineItems', 'markup', 'tax', 'notes', 'terms'];
    const update = {};
    for (const k of allowed) if (k in body) update[k] = body[k];
    if (update.kind && !['invoice', 'estimate', 'both'].includes(update.kind)) {
      return json({ error: 'invalid kind' }, 400);
    }
    if (update.lineItems) {
      update.lineItems = update.lineItems.map(li => ({
        desc: String(li.desc || ''),
        qty: Number(li.qty || 1),
        unitPrice: Number(li.unitPrice || 0),
      }));
    }
    update.updatedAt = new Date();
    const D = await db();
    const result = await D.collection('pro_doc_templates').findOneAndUpdate(
      { id },
      { $set: update },
      { returnDocument: 'after', projection: { _id: 0 } }
    );
    const tpl = result?.value || result;
    if (!tpl) return json({ error: 'not found' }, 404);
    return json({ ok: true, template: tpl });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

// DELETE /api/pro/templates/[id]
export async function DELETE(_req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const r = await D.collection('pro_doc_templates').deleteOne({ id });
    if (r.deletedCount === 0) return json({ error: 'not found' }, 404);
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
