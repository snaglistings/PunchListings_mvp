import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {ownedNoteProfile as ownedPrivateProfile} from '@/lib/note-ownership.mjs';
import { db, json } from '@/lib/api-helpers';

// PUT /api/pro/templates/[id] — update
export async function PUT(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const allowed = ['name', 'kind', 'lineItems', 'markup', 'tax', 'notes', 'terms'];
    const update = {};
    for (const k of allowed) if (k in body) update[k] = body[k];
    if (update.kind && !['invoice', 'estimate', 'both'].includes(update.kind)) {
      return json({ error: 'invalid kind' }, 400);
    }
    if (update.lineItems) {
      update.lineItems = update.lineItems.map(li => ({
        desc: String(li.desc || ''),
        qty: Number(li.qty || 1),
        unitPrice: Number(li.unitPrice || 0),
      }));
    }
    update.updatedAt = new Date();
    const D = await db();
    const col = D.collection('pro_doc_templates');
    const tpl = await col.findOne({id});
    if (!tpl || !tpl._id || !await ownedPrivateProfile(D, await actorFrom(req,D), tpl.proId)) return json({error:'not found'},404);
    if (await col.findOne({id,_id:{$ne:tpl._id}})) return json({error:'ambiguous template identifier'},409);
    const result = await col.updateOne({_id:tpl._id,id,proId:tpl.proId},{$set:update});
    if (!result.matchedCount) return json({error:'not found'},404);
    const {_id,...template} = {...tpl,...update};
    return json({ok:true,template});
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

// DELETE /api/pro/templates/[id]
export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const col = D.collection('pro_doc_templates');
    const tpl = await col.findOne({id});
    if (!tpl || !tpl._id || !await ownedPrivateProfile(D, await actorFrom(req,D), tpl.proId)) return json({error:'not found'},404);
    if (await col.findOne({id,_id:{$ne:tpl._id}})) return json({error:'ambiguous template identifier'},409);
    const r = await col.deleteOne({_id:tpl._id,id,proId:tpl.proId});
    if (r.deletedCount === 0) return json({ error: 'not found' }, 404);
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
