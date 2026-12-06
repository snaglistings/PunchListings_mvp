import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {ownedNoteProfile} from '@/lib/note-ownership.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    if (!proId) return json([]);
    const D = await db();
    const ownership = await ownedNoteProfile(D, await actorFrom(req,D), proId);
    if (!ownership) return json({error:'forbidden'},403);
    await D.collection('pro_notes').createIndex({ proId: 1, updatedAt: -1 }).catch(() => {});
    const notes = await D.collection('pro_notes').find({ proId: {$in: ownership.identifiers} }).sort({ updatedAt: -1 }).toArray();
    return json(notes.map(stripPwd));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { proId, title, content } = body;
    if (!proId) return json({ error: 'proId required' }, 400);
    const D = await db();
    const ownership = await ownedNoteProfile(D, await actorFrom(req,D), proId);
    if (!ownership) return json({error:'forbidden'},403);
    const now = new Date();
    const note = {
      id: uuidv4(), proId: ownership.profile.id,
      title: String(title || 'Untitled').slice(0, 200),
      content: content || '',
      createdAt: now, updatedAt: now,
    };
    await D.collection('pro_notes').insertOne(note);
    return json({ ok: true, note: stripPwd(note) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
