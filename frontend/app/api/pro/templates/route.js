import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {ownedNoteProfile as ownedPrivateProfile} from '@/lib/note-ownership.mjs';
import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

// GET /api/pro/templates?proId=...&kind=invoice|estimate|both
export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    const kind = searchParams.get('kind'); // optional filter
    if (!proId) return json({ error: 'proId required' }, 400);
    const D = await db();
    const ownership = await ownedPrivateProfile(D, await actorFrom(req,D), proId);
    if (!ownership) return json({error:'forbidden'},403);
    const filter = { proId: {$in: ownership.identifiers} };
    if (kind && kind !== 'both') filter.$or = [{ kind }, { kind: 'both' }];
    const templates = await D.collection('pro_doc_templates')
      .find(filter, { projection: { _id: 0 } })
      .sort({ updatedAt: -1, createdAt: -1 })
      .toArray();
    return json(templates);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

// POST /api/pro/templates
// body: { proId, name, kind: 'invoice'|'estimate'|'both', lineItems[], markup, tax, notes, terms }
export async function POST(req) {
  try {
    const body = await req.json();
    const { proId, name, kind = 'both', lineItems = [], markup = 0, tax = 0, notes = '', terms = '' } = body;
    if (!proId) return json({ error: 'proId required' }, 400);
    if (!name?.trim()) return json({ error: 'name required' }, 400);
    if (!['invoice', 'estimate', 'both'].includes(kind)) return json({ error: 'invalid kind' }, 400);

    const D = await db();
    const ownership = await ownedPrivateProfile(D, await actorFrom(req,D), proId);
    if (!ownership) return json({error:'forbidden'},403);
    const tpl = {
      id: uuidv4(),
      proId: ownership.profile.id,
      name: name.trim(),
      kind,
      lineItems: (lineItems || []).map(li => ({
        desc: String(li.desc || ''),
        qty: Number(li.qty || 1),
        unitPrice: Number(li.unitPrice || 0),
      })),
      markup: Number(markup) || 0,
      tax: Number(tax) || 0,
      notes: String(notes || ''),
      terms: String(terms || ''),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await D.collection('pro_doc_templates').insertOne(tpl);
    delete tpl._id;
    return json({ ok: true, template: tpl });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
