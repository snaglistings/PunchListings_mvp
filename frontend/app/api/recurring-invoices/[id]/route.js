import {getUserFromRequest} from '@/lib/jwt';
import {uniqueDocument,documentOwner} from '@/lib/document-workflow.mjs';
import {validateSchedule} from '@/lib/recurring-invoice.mjs';
import { db, json, quoteTotals } from '@/lib/api-helpers';

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const existing=await uniqueDocument(D,'recurring_invoices',id);
    if(!await documentOwner(D,await getUserFromRequest(req,D),existing))return json({error:'not found'},404);
    if(existing.pendingGeneration)return json({error:'Generation pending; retry generation first'},409);
    const allowed = ['clientName', 'clientEmail', 'lineItems', 'markup', 'tax', 'notes', 'frequency', 'active', 'nextDueDate'];
    const upd = {};
    allowed.forEach((k) => { if (body[k] !== undefined) upd[k] = body[k]; });
    let valid;try{valid=validateSchedule({...existing,...upd},quoteTotals);}catch(e){return json({error:e.message},400);}
    const changed=await D.collection('recurring_invoices').updateOne({_id:existing._id,id,proId:existing.proId,nextDueDate:existing.nextDueDate,updatedAt:existing.updatedAt??null,pendingGeneration:null},{$set:{...valid,updatedAt:new Date()}});
    if(!changed.matchedCount)return json({error:'Schedule changed; reload'},409);
    const sched = await D.collection('recurring_invoices').findOne({_id:existing._id,id,proId:existing.proId},{projection:{_id:0}});
    if(!sched)return json({error:'Schedule changed; reload'},409);
    return json(sched);
  } catch (err) {
    return json({error:'Recurring invoice operation failed'},500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const existing=await uniqueDocument(D,'recurring_invoices',id);
    if(!await documentOwner(D,await getUserFromRequest(req,D),existing))return json({error:'not found'},404);
    const deleted=await D.collection('recurring_invoices').deleteOne({_id:existing._id,id,proId:existing.proId,nextDueDate:existing.nextDueDate,updatedAt:existing.updatedAt??null,pendingGeneration:null});
    if(!deleted.deletedCount)return json({error:'Generation pending or schedule changed; reload'},409);
    return json({ ok: true });
  } catch (err) {
    return json({error:'Recurring invoice operation failed'},500);
  }
}
