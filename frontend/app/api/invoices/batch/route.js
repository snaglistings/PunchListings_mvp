import {documentAmounts} from '@/lib/document-amounts.mjs';
import {getUserFromRequest} from '@/lib/jwt';
import {documentProfile,uniqueDocument} from '@/lib/document-workflow.mjs';
import { db, json, quoteTotals } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

// POST /api/invoices/batch — create multiple invoices at once from a template + list of clients
// body: { proId, templateId?, lineItems?, markup?, tax?, notes?, clients: [{ name, email? }, ...] }
export async function POST(req) {
  try {
    const body = await req.json();
    const { proId, templateId, clients } = body;
    if (!proId || !Array.isArray(clients) || clients.length === 0 || clients.length > 100) {
      return json({ error: 'proId and clients[] required' }, 400);
    }
    const D = await db();
    const actor=await getUserFromRequest(req,D),pro=await documentProfile(D,actor,proId);
    if(!pro)return json({error:'forbidden'},403);

    let lineItems = body.lineItems || [];
    let markup = body.markup ?? 0;
    let tax = body.tax ?? 0;
    let notes = body.notes || '';

    if (templateId) {
      if(typeof templateId !== 'string')return json({error:'Invalid template'},400);
      const tpl = await uniqueDocument(D,'estimate_templates',templateId);
      if (!tpl || tpl.proId!==pro.id) return json({ error: 'template not found' }, 404);
      lineItems = tpl.lineItems || lineItems;
      markup = tpl.markup ?? markup;
      tax = tpl.tax ?? tax;
      notes = tpl.notes || notes;
    }

    let amounts;
    try { amounts=documentAmounts({lineItems,markup,tax},quoteTotals); }
    catch(e){return json({error:e.message},400);}
    if(clients.some(c=>!c||typeof c.name!=='string'||!c.name.trim()||(c.email!=null&&typeof c.email!=='string')))return json({error:'Invalid client list'},400);
    const created = [];
    for (const c of clients) {

      const inv = {
        id: uuidv4(),
        proId:pro.id,
        clientName: String(c.name).slice(0, 120),
        clientEmail: String(c.email || '').slice(0, 200),
        ...amounts,
        notes:String(notes).slice(0,10000),
        status: 'unpaid',
        createdAt: new Date(),
        updatedAt:new Date(),
        batchTag: typeof body.batchTag==='string'?body.batchTag.slice(0,120):null
      };
      await D.collection('invoices').insertOne(inv);
      const { _id, ...rest } = inv;
      created.push(rest);
    }
    return json({ ok: true, count: created.length, invoices: created }, 201);
  } catch (err) {
    return json({ error: 'Batch creation failed; review existing invoices before retrying' }, 500);
  }
}
