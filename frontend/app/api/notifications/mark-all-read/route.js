import { db, json } from '@/lib/api-helpers';

export async function POST(req) {
  try {
    const body = await req.json();
    const { userId } = body;
    if (userId) {
      const D = await db();
      await D.collection('notifications').updateMany({ userId }, { $set: { read: true } });
    }
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
