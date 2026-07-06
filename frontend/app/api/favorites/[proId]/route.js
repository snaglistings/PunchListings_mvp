import { db, json } from '@/lib/api-helpers';

export async function DELETE(req, { params }) {
  try {
    const { proId } = await params;
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');
    if (!userId) return json({ error: 'userId required' }, 400);
    const D = await db();
    await D.collection('client_profiles').updateOne({ userId }, { $pull: { favorites: proId } });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
