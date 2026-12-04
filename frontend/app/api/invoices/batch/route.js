import {getUserFromRequest} from '@/lib/jwt';
import {ownedProfile} from '@/lib/core-integrity.mjs';
import { db, json, quoteTotals } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

// POST /api/invoices/batch — create multiple invoices at once from a template + list of clients
// body: { proId, templateId?, lineItems?, markup?, tax?, notes?, clients: [{ name, email? }, ...] }
export async function POST(req) {
  try {
    const body = await req.json();
    const { proId, templateId, clients } = body;
    if (!proId || !Array.isArray(clients) || clients.length === 0) {
      return json({ error: 'proId and clients[] required' }, 400);
    }
    const D = await db();
    const actor=await getUserFromRequest(req,D),pro=await ownedProfile(D,actor,proId);
    if(!pro)return json({error:'forbidden'},403);

    let lineItems = body.lineItems || [];
    let markup = Number(body.markup || 0);
    let tax = Number(body.tax || 0);
    let notes = body.notes || '';

    if (templateId) {
      const tpl = await D.collection('estimate_templates').findOne({ id: templateId,proId:pro.id });
      if (!tpl) return json({ error: 'template not found' }, 404);
      lineItems = tpl.lineItems || lineItems;
      markup = Number(tpl.markup ?? markup);
      tax = Number(tpl.tax ?? tax);
      notes = tpl.notes || notes;
    }

    if (!Array.isArray(lineItems) || lineItems.length === 0) {
      return json({ error: 'lineItems required (directly or via template)' }, 400);
    }

    const created = [];
    for (const c of clients) {
      if (!c || !c.name) continue;
      const totals = quoteTotals({ lineItems, markup, tax });
      const inv = {
        id: uuidv4(),
        proId:pro.id,
        clientName: String(c.name).slice(0, 120),
        clientEmail: String(c.email || '').slice(0, 200),
        lineItems,
        markup,
        tax,
        notes,
        ...totals,
        status: 'unpaid',
        createdAt: new Date(),
        batchTag: body.batchTag || null
      };
      await D.collection('invoices').insertOne(inv);
      const { _id, ...rest } = inv;
      created.push(rest);
    }
    return json({ ok: true, count: created.length, invoices: created }, 201);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
