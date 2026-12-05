import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';

export async function POST(req) {
  try {
    const D = await db();
    const admin = await requireAdminOrSubAdmin(req, D);
    if (!admin) return json({ error: 'forbidden' }, 403);
    const body = await req.json();
    const ids = body?.ids;
    if (!Array.isArray(ids) || ids.length > 100 || ids.some((id) => typeof id !== 'string' || id.length > 80)) {
      return json({ error: 'Provide a valid ordered list of media IDs.' }, 400);
    }
    if (new Set(ids).size !== ids.length) return json({ error: 'Media IDs must be unique.' }, 400);
    const collection = D.collection('landing_page_media');
    const existing = await collection.find({}, { projection: { id: 1 } }).toArray();
    if (existing.length !== ids.length || existing.some((item) => !ids.includes(item.id))) {
      return json({ error: 'The library changed. Refresh before saving its order.' }, 409);
    }
    if (!ids.length) return json({ ok: true });
    const now = new Date();
    await collection.bulkWrite(ids.map((id, displayOrder) => ({
      updateOne: { filter: { id }, update: { $set: { displayOrder, updatedAt: now } } },
    })));
    return json({ ok: true });
  } catch (err) {
    console.error('[landing-media] reorder failed:', err?.message);
    return json({ error: 'Could not save media order' }, 500);
  }
}
