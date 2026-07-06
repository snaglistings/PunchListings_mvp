/**
 * POST /api/invoices/[id]/unpay
 *
 * Pro un-marks a previously-paid invoice. Requires `reason` in body.
 * Appends an entry to invoice.history[] for audit.
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const reason = (body.reason || '').trim();
    if (!reason) return json({ error: 'A reason is required to un-mark this invoice as paid' }, 400);

    const D = await db();
    const inv = await D.collection('invoices').findOne({ id });
    if (!inv) return json({ error: 'not found' }, 404);
    if (inv.status !== 'paid') return json({ error: 'Invoice is not currently marked paid' }, 409);

    const historyEntry = {
      id: uuidv4(),
      type: 'unpaid',
      at: new Date(),
      actorRole: body.actorRole || 'pro',
      actorId: body.actorId || null,
      reason,
    };

    await D.collection('invoices').updateOne(
      { id },
      { $set: { status: 'unpaid', paidAt: null, unpaidAt: new Date(), unpaidReason: reason }, $push: { history: historyEntry } }
    );
    const updated = await D.collection('invoices').findOne({ id });
    return json({ ok: true, invoice: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
