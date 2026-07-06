import { db, json } from '@/lib/api-helpers';

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    await D.collection('notifications').updateOne({ id }, { $set: { read: true } });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
