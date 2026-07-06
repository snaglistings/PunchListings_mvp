import { db, json, stripPwd, quoteTotals } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const D = await db();
    const filter = searchParams.get('proId') ? { proId: searchParams.get('proId') } : {};
    const invs = await D.collection('invoices').find(filter).sort({ createdAt: -1 }).toArray();
    return json(invs.map(stripPwd));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const D = await db();
    const totals = quoteTotals(body);
    const inv = {
      id: uuidv4(), quoteId: body.quoteId || null, leadId: body.leadId || null, proId: body.proId,
      clientName: body.clientName || '', lineItems: body.lineItems || [],
      markup: Number(body.markup || 0), tax: Number(body.tax || 0), notes: body.notes || '',
      ...totals, status: 'unpaid', createdAt: new Date()
    };
    await D.collection('invoices').insertOne(inv);
    return json({ ok: true, invoice: stripPwd(inv) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
