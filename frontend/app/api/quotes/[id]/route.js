import {documentAmounts} from '@/lib/document-amounts.mjs';
import {clientDocument} from '@/lib/client-documents.mjs';
/**
 * GET / PATCH / DELETE /api/quotes/[id]
 *
 * PATCH editable fields: lineItems, markup, tax, notes, clientName, status.
 * Totals (subtotal, markupAmt, taxAmt, total) are recomputed server-side.
 * Approved quotes (already converted to an invoice) are read-only — PATCH 409s.
 */
import {getUserFromRequest} from '@/lib/jwt';
import {uniqueDocument,documentOwner,canReadDocument,recipientFor,notifyDocument,revisionFilter,notificationEvent,flushDocumentNotifications} from '@/lib/document-workflow.mjs';
import { db, json, stripPwd, quoteTotals } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const q = await uniqueDocument(D,'quotes',id);
    if (!q) return json({ error: 'not found' }, 404);
    const actor=await getUserFromRequest(req,D);
    if(!await canReadDocument(D,actor,q,'quotes'))return json({error:'not found'},404);
    if(actor.role==='client'){
      const pro=await D.collection('pro_profiles').findOne({id:q.proId});
      return json(clientDocument(q,'quotes',pro));
    }
    return json(stripPwd(q));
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
    const existing = await uniqueDocument(D,'quotes',id);
    if (!existing) return json({ error: 'not found' }, 404);
    const actor=await getUserFromRequest(req,D);
    if(!await documentOwner(D,actor,existing))return json({error:'not found'},404);
    if(existing.acceptedAt || existing.status==='accepted')return json({error:'Accepted documents cannot be edited'},409);
    if (existing.status === 'approved') {
      return json({ error: 'Quote is approved (already converted to an invoice) and cannot be edited' }, 409);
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
    const notification=notificationEvent(recipient?.id,{id:historyEntry.id,type:'quote',title:'Document revised',body:'A revised document is ready for review',link:'/client/dashboard?tab=estimates'});
    const changed=await D.collection('quotes').updateOne(
      revisionFilter(existing),
      { $set: patch, $push: { history: historyEntry,...(notification?{notificationOutbox:notification}:{}) } }
    );
    if(!changed.matchedCount)return json({error:'Document changed; reload'},409);
    const updated = await D.collection('quotes').findOne({_id:existing._id,id,proId:existing.proId});
    if(!updated)return json({error:'Document changed; reload'},409);
    if(notification){try{await flushDocumentNotifications(D,notification.userId);}catch{}}
    return json({ ok: true, quote: stripPwd(updated) });
  } catch (err) {
    return json({ error: 'Document operation failed' }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const q = await uniqueDocument(D,'quotes',id);
    if (!q) return json({ error: 'not found' }, 404);
    if(!await documentOwner(D,await getUserFromRequest(req,D),q))return json({error:'not found'},404);
    if(q.lastSentAt || q.acceptedAt || q.dashboardDeliveredAt || q.deliveryRetentionRequired || q.status==='accepted')return json({error:'Delivered documents cannot be deleted'},409);
    if (q.status === 'approved') return json({ error: 'Approved quotes cannot be deleted' }, 409);
    // Older delivery receipts may predate the retention marker. Preserve them
    // even if historical document timestamps are absent or ambiguous.
    if(await D.collection('document_deliveries').findOne({kind:'quotes',logicalId:q.id,proId:q.proId}))return json({error:'Delivery evidence must be retained'},409);
    const deleted=await D.collection('quotes').deleteOne({...revisionFilter(q),lastSentAt:null,dashboardDeliveredAt:null,deliveryRetentionRequired:{$ne:true}});
    if(!deleted.deletedCount)return json({error:'Document changed; reload'},409);
    return json({ ok: true });
  } catch (err) {
    return json({ error: 'Document operation failed' }, 500);
  }
}
