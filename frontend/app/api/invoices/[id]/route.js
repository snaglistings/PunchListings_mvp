/**
 * GET / PATCH / DELETE /api/invoices/[id]
 *
 * PATCH editable fields: lineItems, markup, tax, notes, clientName, status.
 * Totals (subtotal, markupAmt, taxAmt, total) are recomputed server-side.
 * Paid invoices are read-only — PATCH/DELETE 409.
 */
import {getUserFromRequest} from '@/lib/jwt';
import {documentOwner,canReadDocument,recipientFor,notifyDocument,revisionFilter,notificationEvent,flushDocumentNotifications} from '@/lib/document-workflow.mjs';
import { db, json, stripPwd, quoteTotals } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const inv = await D.collection('invoices').findOne({ id });
    if (!inv) return json({ error: 'not found' }, 404);
    const actor=await getUserFromRequest(req,D);
    if(!await canReadDocument(D,actor,inv,'invoices'))return json({error:'not found'},404);
    return json(stripPwd(inv));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

const EDITABLE = ['lineItems', 'markup', 'tax', 'notes', 'clientName'];

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const existing = await D.collection('invoices').findOne({ id });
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
    if (Array.isArray(patch.lineItems)) {
      patch.lineItems = patch.lineItems
        .map(li => ({
          _id: li._id || undefined,
          desc: String(li.desc || li.description || '').slice(0, 500),
          qty: Number(li.qty || 0),
          unitPrice: Number(li.unitPrice || li.price || 0),
        }))
        .filter(li => li.desc || li.qty > 0 || li.unitPrice > 0);
    }
    if (patch.markup !== undefined) patch.markup = Math.max(0, Number(patch.markup) || 0);
    if (patch.tax    !== undefined) patch.tax    = Math.max(0, Number(patch.tax)    || 0);

    const merged = { ...existing, ...patch };
    const totals = quoteTotals(merged);
    Object.assign(patch, totals);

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
    const updated = await D.collection('invoices').findOne({ id });
    if(notification){try{await flushDocumentNotifications(D,notification.userId);}catch{}}
    return json({ ok: true, invoice: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const inv = await D.collection('invoices').findOne({ id });
    if (!inv) return json({ error: 'not found' }, 404);
    if(!await documentOwner(D,await getUserFromRequest(req,D),inv))return json({error:'not found'},404);
    if(inv.lastSentAt || inv.acceptedAt)return json({error:'Delivered documents cannot be deleted'},409);
    if (inv.status === 'paid') return json({ error: 'Paid invoices cannot be deleted' }, 409);
    await D.collection('invoices').deleteOne(revisionFilter(inv));
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
