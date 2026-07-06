import { db, json, stripPwd, quoteTotals } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const D = await db();
    const filter = searchParams.get('proId') ? { proId: searchParams.get('proId') } : {};
    const quotes = await D.collection('quotes').find(filter).sort({ createdAt: -1 }).toArray();
    return json(quotes.map(stripPwd));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const D = await db();
    const totals = quoteTotals(body);
    const quote = {
      id: uuidv4(), leadId: body.leadId || null, proId: body.proId,
      clientName: body.clientName || '', lineItems: body.lineItems || [],
      markup: Number(body.markup || 0), tax: Number(body.tax || 0), notes: body.notes || '',
      status: 'draft', ...totals, createdAt: new Date()
    };
    await D.collection('quotes').insertOne(quote);
    return json({ ok: true, quote: stripPwd(quote) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
