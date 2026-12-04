import {getUserFromRequest} from '@/lib/jwt';
import {documentOwner} from '@/lib/document-workflow.mjs';
import { db, json, quoteTotals } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

const FREQ_DAYS = { weekly: 7, biweekly: 14, monthly: 30, quarterly: 90 };

function addDays(iso, days) {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

// Manual "generate now" — creates one invoice and advances the schedule by one cycle
export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const s = await D.collection('recurring_invoices').findOne({ id });
    if (!s || !await documentOwner(D,await getUserFromRequest(req,D),s)) return json({ error: 'not found' }, 404);
    const totals = quoteTotals(s);
    const inv = {
      id: uuidv4(),
      proId: s.proId,
      recurringId: s.id,
      clientName: s.clientName,
      clientEmail: s.clientEmail || '',
      lineItems: s.lineItems || [],
      markup: Number(s.markup || 0),
      tax: Number(s.tax || 0),
      notes: s.notes || '',
      ...totals,
      status: 'unpaid',
      createdAt: new Date()
    };
    await D.collection('invoices').insertOne(inv);
    const days = FREQ_DAYS[s.frequency] || 30;
    const newNext = addDays(s.nextDueDate || new Date().toISOString(), days);
    await D.collection('recurring_invoices').updateOne(
      { id },
      { $set: { nextDueDate: newNext, lastGeneratedAt: new Date().toISOString() } }
    );
    const { _id, ...rest } = inv;
    return json({ ok: true, invoice: rest });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
