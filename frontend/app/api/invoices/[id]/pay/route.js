import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    let body = {};
    try { body = await req.json(); } catch (_) {}
    const D = await db();
    const historyEntry = {
      id: uuidv4(),
      type: 'paid',
      at: new Date(),
      actorRole: body.actorRole || 'pro',
      actorId: body.actorId || null,
      note: body.note || null,
    };
    await D.collection('invoices').updateOne(
      { id },
      { $set: { status: 'paid', paidAt: new Date() }, $push: { history: historyEntry } }
    );
    const inv = await D.collection('invoices').findOne({ id });
    if (inv) {
      const pro = await D.collection('pro_profiles').findOne({ id: inv.proId });
      if (pro) await D.collection('notifications').insertOne({
        id: uuidv4(), userId: pro.userId, type: 'invoice',
        title: 'Invoice paid!',
        body: `${inv.clientName} paid invoice #${inv.id.slice(0,8).toUpperCase()} ($${inv.total?.toFixed(2)})`,
        link: '/pro/dashboard?tab=invoices', read: false, createdAt: new Date()
      });
    }
    return json({ ok: true, invoice: stripPwd(inv) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
