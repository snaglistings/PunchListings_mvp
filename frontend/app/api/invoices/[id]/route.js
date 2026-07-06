/**
 * GET / PATCH / DELETE /api/invoices/[id]
 *
 * PATCH editable fields: lineItems, markup, tax, notes, clientName, status.
 * Totals (subtotal, markupAmt, taxAmt, total) are recomputed server-side.
 * Paid invoices are read-only — PATCH/DELETE 409.
 */
import { db, json, stripPwd, quoteTotals } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(_req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const inv = await D.collection('invoices').findOne({ id });
    if (!inv) return json({ error: 'not found' }, 404);
    return json(stripPwd(inv));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

const EDITABLE = ['lineItems', 'markup', 'tax', 'notes', 'clientName', 'status'];

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const existing = await D.collection('invoices').findOne({ id });
    if (!existing) return json({ error: 'not found' }, 404);
    if (existing.status === 'paid') {
      return json({ error: 'Paid invoices cannot be edited' }, 409);
    }

    const patch = { updatedAt: new Date() };
    const changedFields = [];
    for (const k of EDITABLE) if (body[k] !== undefined) { patch[k] = body[k]; changedFields.push(k); }
    if (Array.isArray(patch.lineItems)) {
      patch.lineItems = patch.lineItems
        .map(li => ({
          _id: li._id || undefined,
          desc: String(li.desc || li.description || '').slice(0, 500),
          qty: Number(li.qty || 0),
          unitPrice: Number(li.unitPrice || li.price || 0),
        }))
        .filter(li => li.desc || li.qty > 0 || li.unitPrice > 0);
    }
    if (patch.markup !== undefined) patch.markup = Math.max(0, Number(patch.markup) || 0);
    if (patch.tax    !== undefined) patch.tax    = Math.max(0, Number(patch.tax)    || 0);

    const merged = { ...existing, ...patch };
    const totals = quoteTotals(merged);
    Object.assign(patch, totals);

    const historyEntry = {
      id: uuidv4(),
      type: 'edit',
      at: new Date(),
      actorRole: body.actorRole || 'pro',
      actorId: body.actorId || null,
      fields: changedFields,
      note: body.note || null,
    };

    await D.collection('invoices').updateOne(
      { id },
      { $set: patch, $push: { history: historyEntry } }
    );
    const updated = await D.collection('invoices').findOne({ id });
    return json({ ok: true, invoice: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(_req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const inv = await D.collection('invoices').findOne({ id });
    if (!inv) return json({ error: 'not found' }, 404);
    if (inv.status === 'paid') return json({ error: 'Paid invoices cannot be deleted' }, 409);
    await D.collection('invoices').deleteOne({ id });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
