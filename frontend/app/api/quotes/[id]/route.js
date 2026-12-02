import {validEstimate} from '@/lib/estimate-share.mjs';
import {getUserFromRequest} from '@/lib/jwt';
/**
 * GET / PATCH / DELETE /api/quotes/[id]
 *
 * PATCH editable fields: lineItems, markup, tax, notes, clientName, status.
 * Totals (subtotal, markupAmt, taxAmt, total) are recomputed server-side.
 * Approved quotes (already converted to an invoice) are read-only — PATCH 409s.
 */
import { db, json, stripPwd, quoteTotals } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const q = await D.collection('quotes').findOne({ id });
    if (!q) return json({ error: 'not found' }, 404);
    const actor=await getUserFromRequest(req,D);
    const own=actor&&await D.collection('pro_profiles').findOne({id:q.proId,userId:actor.id});
    if(!own&&!validEstimate(id,req.headers.get('x-estimate-token'),process.env.ESTIMATE_SHARE_SECRET))return json({error:'forbidden'},403);
    return json(stripPwd(q));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

const EDITABLE = ['lineItems', 'markup', 'tax', 'notes', 'clientName', 'status'];

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const existing = await D.collection('quotes').findOne({ id });
    if (!existing) return json({ error: 'not found' }, 404);
    const actor=await getUserFromRequest(req,D);
    if(!actor||!await D.collection('pro_profiles').findOne({id:existing.proId,userId:actor.id}))return json({error:'forbidden'},403);
    if (existing.status === 'approved') {
      return json({ error: 'Quote is approved (already converted to an invoice) and cannot be edited' }, 409);
    }

    const patch = { updatedAt: new Date() };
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
      actorRole: body.actorRole || 'pro',
      actorId: body.actorId || null,
      fields: changedFields,
      note: body.note || null,
    };

    await D.collection('quotes').updateOne(
      { id },
      { $set: patch, $push: { history: historyEntry } }
    );
    const updated = await D.collection('quotes').findOne({ id });
    return json({ ok: true, quote: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const q = await D.collection('quotes').findOne({ id });
    if (!q) return json({ error: 'not found' }, 404);
    const actor=await getUserFromRequest(req,D);
    if(!actor||!await D.collection('pro_profiles').findOne({id:q.proId,userId:actor.id}))return json({error:'forbidden'},403);
    if (q.status === 'approved') return json({ error: 'Approved quotes cannot be deleted' }, 409);
    await D.collection('quotes').deleteOne({ id });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
