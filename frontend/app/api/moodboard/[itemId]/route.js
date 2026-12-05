import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

function normalizeItem(it) {
  if (typeof it === 'string') {
    return { id: uuidv4(), url: it, title: '', note: '', industry: 'general', createdAt: new Date().toISOString() };
  }
  return {
    id: it.id || uuidv4(),
    url: it.url || '',
    title: it.title || '',
    note: it.note || '',
    industry: it.industry || 'general',
    createdAt: it.createdAt || new Date().toISOString()
  };
}

export async function PATCH(req, { params }) {
  try {
    const { itemId } = await params;
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');
    if (!userId) return json({ error: 'userId required' }, 400);
    const body = await req.json();
    const D = await db();
    const cp = await D.collection('client_profiles').findOne({ userId });
    if (!cp) return json({ error: 'profile not found' }, 404);
    const items = (cp.moodboard || []).map(normalizeItem);
    const idx = items.findIndex((i) => i.id === itemId);
    if (idx === -1) return json({ error: 'item not found' }, 404);
    const allowed = ['url', 'title', 'note', 'industry'];
    allowed.forEach((k) => {
      if (body[k] !== undefined) items[idx][k] = String(body[k]).slice(0, k === 'note' ? 400 : 200);
    });
    await D.collection('client_profiles').updateOne({ userId }, { $set: { moodboard: items } });
    return json(items[idx]);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(req, { params }) {
  try {
    const { itemId } = await params;
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');
    if (!userId) return json({ error: 'userId required' }, 400);
    const D = await db();
    const cp = await D.collection('client_profiles').findOne({ userId });
    if (!cp) return json({ ok: true });
    const items = (cp.moodboard || []).map(normalizeItem).filter((i) => i.id !== itemId);
    await D.collection('client_profiles').updateOne({ userId }, { $set: { moodboard: items } });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
