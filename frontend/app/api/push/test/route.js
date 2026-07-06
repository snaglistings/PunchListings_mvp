/**
 * POST /api/push/test
 *   body: { userId, title?, body?, url? }
 *
 * Routes a test push through the queue → mock dispatcher → writes
 * push_logs row + an in-app notification. Useful for verifying the
 * SSE + push pipeline end-to-end without any external SDK.
 */
import { db, json } from '@/lib/api-helpers';
import { getQueue } from '@/lib/queue';
import { bootQueueWorkers } from '@/lib/queue-bootstrap';

bootQueueWorkers();

export async function POST(req) {
  try {
    await db();
    const body = await req.json();
    const { userId, title, body: text, url } = body || {};
    if (!userId) return json({ error: 'userId required' }, 400);
    const job = await getQueue('push:dispatch').add({
      userId,
      title: title || 'Test push',
      body:  text  || 'This is a mock push notification.',
      url:   url   || '/notifications',
    });
    return json({ ok: true, jobId: job.id, provider: 'mock' });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
