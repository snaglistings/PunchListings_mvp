/**
 * POST /api/invoices/[id]/accept
 *
 * Records a client (or pro on their behalf) acceptance of the invoice.
 * Stores acceptedAt + acceptedBy + appends a history entry. Idempotent —
 * re-accepting just refreshes the timestamp + adds another history entry.
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const D = await db();
    const inv = await D.collection('invoices').findOne({ id });
    if (!inv) return json({ error: 'not found' }, 404);

    const historyEntry = {
      id: uuidv4(),
      type: 'accepted',
      at: new Date(),
      actorRole: body.actorRole || 'client',
      actorId: body.actorId || null,
      actorName: body.actorName || inv.clientName || null,
      note: body.note || null,
    };

    await D.collection('invoices').updateOne(
      { id },
      {
        $set: {
          acceptedAt: new Date(),
          acceptedBy: body.actorId || body.actorName || inv.clientName || null,
          acceptedByRole: body.actorRole || 'client',
        },
        $push: { history: historyEntry },
      }
    );
    const updated = await D.collection('invoices').findOne({ id });

    // Notify the pro
    const pro = await D.collection('pro_profiles').findOne({ id: updated.proId });
    if (pro) {
      await D.collection('notifications').insertOne({
        id: uuidv4(), userId: pro.userId, type: 'invoice',
        title: 'Invoice accepted',
        body: `${updated.clientName || 'Client'} accepted invoice #${updated.id.slice(0,8).toUpperCase()}`,
        link: '/pro/dashboard?tab=invoices', read: false, createdAt: new Date(),
      });
    }

    return json({ ok: true, invoice: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
