import {documentAmounts} from '@/lib/document-amounts.mjs';
import {clientDocument} from '@/lib/client-documents.mjs';
/**
 * GET / PATCH / DELETE /api/invoices/[id]
 *
 * PATCH editable fields: lineItems, markup, tax, notes, clientName, status.
 * Totals (subtotal, markupAmt, taxAmt, total) are recomputed server-side.
 * Paid invoices are read-only — PATCH/DELETE 409.
 */
import {getUserFromRequest} from '@/lib/jwt';
import {uniqueDocument,documentOwner,canReadDocument,recipientFor,notifyDocument,revisionFilter,notificationEvent,flushDocumentNotifications} from '@/lib/document-workflow.mjs';
import { db, json, stripPwd, quoteTotals } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const inv = await uniqueDocument(D,'invoices',id);
    if (!inv) return json({ error: 'not found' }, 404);
    const actor=await getUserFromRequest(req,D);
    if(!await canReadDocument(D,actor,inv,'invoices'))return json({error:'not found'},404);
    if(actor.role==='client'){
      const pro=await D.collection('pro_profiles').findOne({id:inv.proId});
      return json(clientDocument(inv,'invoices',pro));
    }
    return json(stripPwd(inv));
  } catch (err) {
    return json({ error: 'Document operation failed' }, 500);
  }
}

const EDITABLE = ['lineItems', 'markup', 'tax', 'notes', 'clientName'];

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const existing = await uniqueDocument(D,'invoices',id);
    if (!existing) return json({ error: 'not found' }, 404);
    const actor=await getUserFromRequest(req,D);
    if(!await documentOwner(D,actor,existing))return json({error:'not found'},404);
    if(existing.acceptedAt || existing.status==='accepted')return json({error:'Accepted documents cannot be edited'},409);
    if (existing.status === 'paid') {
      return json({ error: 'Paid invoices cannot be edited' }, 409);
    }

    const patch = { updatedAt: new Date(), reviewStatus:'awaiting_review' };
    const changedFields = [];
    for (const k of EDITABLE) if (body[k] !== undefined) { patch[k] = body[k]; changedFields.push(k); }
    try{
      Object.assign(patch,documentAmounts({...existing,...patch},quoteTotals));
      if(patch.notes!==undefined){if(typeof patch.notes!=='string')throw Error('Invalid notes');patch.notes=patch.notes.slice(0,10000);}
      if(patch.clientName!==undefined){if(typeof patch.clientName!=='string')throw Error('Invalid client name');patch.clientName=patch.clientName.slice(0,120);}
    }catch(e){return json({error:e.message},400);}

    const historyEntry = {
      id: uuidv4(),
      type: 'edit',
      at: new Date(),
      actorRole: actor.role,
      actorId: actor.id,
      fields: changedFields,
      note: body.note || null,
    };

    const recipient=existing.lastSentAt?await recipientFor(D,existing):null;
    const notification=notificationEvent(recipient?.id,{id:historyEntry.id,type:'invoice',title:'Document revised',body:'A revised document is ready for review',link:'/client/dashboard?tab=invoices'});
    const changed=await D.collection('invoices').updateOne(
      revisionFilter(existing),
      { $set: patch, $push: { history: historyEntry,...(notification?{notificationOutbox:notification}:{}) } }
    );
    if(!changed.matchedCount)return json({error:'Document changed; reload'},409);
    const updated = await D.collection('invoices').findOne({_id:existing._id,id,proId:existing.proId});
    if(!updated)return json({error:'Document changed; reload'},409);
    if(notification){try{await flushDocumentNotifications(D,notification.userId);}catch{}}
    return json({ ok: true, invoice: stripPwd(updated) });
  } catch (err) {
    return json({ error: 'Document operation failed' }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const inv = await uniqueDocument(D,'invoices',id);
    if (!inv) return json({ error: 'not found' }, 404);
    if(!await documentOwner(D,await getUserFromRequest(req,D),inv))return json({error:'not found'},404);
    if(inv.lastSentAt || inv.acceptedAt || inv.dashboardDeliveredAt || inv.deliveryRetentionRequired || inv.status==='accepted')return json({error:'Delivered documents cannot be deleted'},409);
    if (inv.status === 'paid') return json({ error: 'Paid invoices cannot be deleted' }, 409);
    // Older delivery receipts may predate the retention marker. Preserve them
    // even if historical document timestamps are absent or ambiguous.
    if(await D.collection('document_deliveries').findOne({kind:'invoices',logicalId:inv.id,proId:inv.proId}))return json({error:'Delivery evidence must be retained'},409);
    const deleted=await D.collection('invoices').deleteOne({...revisionFilter(inv),lastSentAt:null,dashboardDeliveredAt:null,deliveryRetentionRequired:{$ne:true}});
    if(!deleted.deletedCount)return json({error:'Document changed; reload'},409);
    return json({ ok: true });
  } catch (err) {
    return json({ error: 'Document operation failed' }, 500);
  }
}
