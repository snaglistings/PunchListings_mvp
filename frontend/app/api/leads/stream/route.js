import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicLead,canSeeLead} from '@/lib/core-integrity.mjs';
import {db} from '@/lib/api-helpers';
/**
 * GET /api/leads/stream?proId=<id>
 *
 * Server-Sent Events stream of new/updated leads targeted at a specific pro.
 * Used by the Pro dashboard to receive realtime dispatch without polling.
 *
 * Connection lifecycle:
 *   1. Immediately sends { type: 'connected' }
 *   2. Forwards every realtime event emitted on `pro:{proId}` channel
 *   3. Sends { type: 'ping' } every 25 s to keep the connection alive through
 *      reverse proxies / CDNs (matches the chat SSE pattern).
 *
 * In-process realtime bus — swap to Redis pub/sub for multi-pod by replacing
 * `lib/realtime.js`. SSE wire format does NOT change.
 */
import { subscribePro } from '@/lib/realtime';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const enc = new TextEncoder();
const sse = (payload) => enc.encode(`data: ${JSON.stringify(payload)}\n\n`);

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const proId = searchParams.get('proId') || '';
  if (!proId) {
    return new Response('proId required', { status: 400 });
  }

  const D=await db();
  if(!await ownedProfile(D,await actorFrom(req,D),proId))return new Response('Forbidden',{status:403});
  let cleanup;

  const stream = new ReadableStream({
    start(controller) {
      try { controller.enqueue(sse({ type: 'connected', proId })); } catch { return; }

      const unsub = subscribePro(proId, (payload) => {
        try { controller.enqueue(sse(payload.lead?{...payload,lead:publicLead(payload.lead)}:payload)); } catch { /* disconnected */ }
      });

      const heartbeat = setInterval(() => {
        try { controller.enqueue(sse({ type: 'ping' })); } catch { /* closed */ }
      }, 25_000);

      cleanup = () => {
        clearInterval(heartbeat);
        try { unsub(); } catch (_) {}
        try { controller.close(); } catch (_) {}
      };
      req.signal.addEventListener('abort', cleanup);
    },
    cancel() { cleanup?.(); },
  });

  return new Response(stream, {
    headers: {
      'Content-Type':       'text/event-stream',
      'Cache-Control':      'no-cache, no-transform',
      'Connection':         'keep-alive',
      'X-Accel-Buffering':  'no',
    },
  });
}
