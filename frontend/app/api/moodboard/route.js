import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

// Normalize: legacy moodboard was an array of URL strings.
// New shape: [{ id, url, title, note, industry, createdAt }]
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

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');
    if (!userId) return json([]);
    const D = await db();
    const cp = await D.collection('client_profiles').findOne({ userId });
    const items = (cp?.moodboard || []).map(normalizeItem);
    return json(items);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { userId, url, title, note, industry } = body;
    if (!userId || !url) return json({ error: 'userId and url required' }, 400);
    const D = await db();
    const item = {
      id: uuidv4(),
      url: String(url).trim(),
      title: String(title || '').slice(0, 80),
      note: String(note || '').slice(0, 400),
      industry: String(industry || 'general').slice(0, 40),
      createdAt: new Date().toISOString()
    };
    // Ensure profile exists; normalize legacy moodboard then push new item
    const cp = await D.collection('client_profiles').findOne({ userId });
    if (!cp) {
      await D.collection('client_profiles').insertOne({ id: uuidv4(), userId, favorites: [], moodboard: [item] });
    } else {
      const existing = (cp.moodboard || []).map(normalizeItem);
      existing.unshift(item);
      await D.collection('client_profiles').updateOne({ userId }, { $set: { moodboard: existing } });
    }
    return json(item, 201);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
