import {getUserFromRequest} from '@/lib/jwt';
import {documentOwner} from '@/lib/document-workflow.mjs';
import { db, json } from '@/lib/api-helpers';

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const existing=await D.collection('recurring_invoices').findOne({id});
    if(!await documentOwner(D,await getUserFromRequest(req,D),existing))return json({error:'not found'},404);
    const allowed = ['clientName', 'clientEmail', 'lineItems', 'markup', 'tax', 'notes', 'frequency', 'active', 'nextDueDate'];
    const upd = {};
    allowed.forEach((k) => { if (body[k] !== undefined) upd[k] = body[k]; });
    await D.collection('recurring_invoices').updateOne({ id,proId:existing.proId }, { $set: upd });
    const sched = await D.collection('recurring_invoices').findOne({ id }, { projection: { _id: 0 } });
    return json(sched);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const existing=await D.collection('recurring_invoices').findOne({id});
    if(!await documentOwner(D,await getUserFromRequest(req,D),existing))return json({error:'not found'},404);
    await D.collection('recurring_invoices').deleteOne({ id,proId:existing.proId });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
