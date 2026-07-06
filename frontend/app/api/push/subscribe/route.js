/**
 * POST /api/push/subscribe
 *   body: { userId, endpoint?, keys?, ua? }
 *   Mock-friendly: if no endpoint provided we synthesize a deterministic mock://
 *   one tied to the user so dev clients can register without a real VAPID key.
 *
 * DELETE /api/push/subscribe?userId=<id>&endpoint=<endpoint?>
 */
import { db, json } from '@/lib/api-helpers';
import { saveSubscription, deleteSubscription } from '@/lib/push-server';
import { bootQueueWorkers } from '@/lib/queue-bootstrap';

bootQueueWorkers();

export async function POST(req) {
  try {
    await db();
    const body = await req.json();
    const { userId, endpoint, keys, ua } = body || {};
    if (!userId) return json({ error: 'userId required' }, 400);
    const r = await saveSubscription({ userId, endpoint, keys, ua: ua || req.headers.get('user-agent') });
    return json({ ok: true, ...r });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function DELETE(req) {
  try {
    await db();
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');
    const endpoint = searchParams.get('endpoint');
    if (!userId) return json({ error: 'userId required' }, 400);
    const r = await deleteSubscription({ userId, endpoint });
    return json({ ok: true, ...r });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
