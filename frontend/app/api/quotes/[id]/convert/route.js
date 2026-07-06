import { db, json, stripPwd, quoteTotals } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const quote = await D.collection('quotes').findOne({ id });
    if (!quote) return json({ error: 'not found' }, 404);
    const totals = quoteTotals(quote);
    const invoice = {
      id: uuidv4(), quoteId: id, leadId: quote.leadId, proId: quote.proId,
      clientName: quote.clientName, lineItems: quote.lineItems, markup: quote.markup,
      tax: quote.tax, notes: quote.notes || '', ...totals, status: 'unpaid', createdAt: new Date()
    };
    await D.collection('invoices').insertOne(invoice);
    await D.collection('quotes').updateOne({ id }, { $set: { status: 'approved' } });
    return json({ ok: true, invoice: stripPwd(invoice) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
