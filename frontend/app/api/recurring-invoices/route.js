import {getUserFromRequest} from '@/lib/jwt';
import {ownedProfile} from '@/lib/core-integrity.mjs';
import { db, json, quoteTotals } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

const FREQ_DAYS = { weekly: 7, biweekly: 14, monthly: 30, quarterly: 90 };

function addDays(iso, days) {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

// Generate any due invoices for active recurring schedules (catch-up for past-due as well)
async function generateDueForPro(D, proId) {
  const now = new Date();
  const schedules = await D.collection('recurring_invoices').find({ proId, active: true }).toArray();
  for (const s of schedules) {
    let next = new Date(s.nextDueDate);
    const days = FREQ_DAYS[s.frequency] || 30;
    let lastGen = s.lastGeneratedAt;
    let generated = 0;
    while (next <= now && generated < 12) {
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
      lastGen = new Date().toISOString();
      next = new Date(addDays(next.toISOString(), days));
      generated += 1;
    }
    if (generated > 0) {
      await D.collection('recurring_invoices').updateOne(
        { id: s.id },
        { $set: { nextDueDate: next.toISOString(), lastGeneratedAt: lastGen } }
      );
    }
  }
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    if (!proId) return json([]);
    const D = await db();
    const pro=await ownedProfile(D,await getUserFromRequest(req,D),proId);
    if(!pro)return json({error:'forbidden'},403);
    await generateDueForPro(D, pro.id);
    const items = await D.collection('recurring_invoices').find({ proId:pro.id }).sort({ createdAt: -1 }).toArray();
    return json(items.map(({ _id, ...rest }) => rest));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { proId, clientName, clientEmail, lineItems, markup, tax, notes, frequency, startDate } = body;
    if (!proId || !clientName) return json({ error: 'proId and clientName required' }, 400);
    if (!FREQ_DAYS[frequency]) return json({ error: 'frequency must be weekly|biweekly|monthly|quarterly' }, 400);
    const D = await db();
    const pro=await ownedProfile(D,await getUserFromRequest(req,D),proId);
    if(!pro)return json({error:'forbidden'},403);
    const start = startDate ? new Date(startDate) : new Date();
    const sched = {
      id: uuidv4(),
      proId:pro.id,
      clientName: String(clientName).slice(0, 120),
      clientEmail: String(clientEmail || '').slice(0, 200),
      lineItems: Array.isArray(lineItems) ? lineItems : [],
      markup: Number(markup || 0),
      tax: Number(tax || 0),
      notes: String(notes || '').slice(0, 1000),
      frequency,
      startDate: start.toISOString(),
      nextDueDate: start.toISOString(),
      lastGeneratedAt: null,
      active: true,
      createdAt: new Date().toISOString()
    };
    await D.collection('recurring_invoices').insertOne(sched);
    const { _id, ...rest } = sched;
    return json(rest, 201);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
