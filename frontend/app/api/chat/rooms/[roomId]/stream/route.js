/**
 * GET /api/chat/rooms/[roomId]/stream
 *
 * Server-Sent Events stream for real-time chat.
 * The client connects once; this handler pushes new messages
 * and typing events as they happen — no polling needed.
 *
 * Query params:
 *   userId  – required; marks messages as read on arrival
 */

import { chatEmitter } from '@/lib/chat-events';
import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {chatAccount,chatRoom,roomFilter} from '@/lib/chat-security.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const enc = new TextEncoder();

function sseChunk(payload) {
  return enc.encode(`data: ${JSON.stringify(payload)}\n\n`);
}

export async function GET(req, { params }) {
  const { roomId } = await params;
  const { searchParams } = new URL(req.url);
  const D=await db(),actor=await getUserFromRequest(req,D),u=await chatAccount(D,actor,searchParams.get('userId')),r=await chatRoom(D,u,roomId);
  if(!r)return json({error:'Forbidden'},403);
  const allowed=async()=>{const current=await chatAccount(D,await getUserFromRequest(req,D),u.id),fresh=await chatRoom(D,current,roomId);return !!fresh&&String(fresh._id)===String(r._id)&&JSON.stringify(fresh.participants)===JSON.stringify(r.participants)&&(fresh.leadId??null)===(r.leadId??null);};

  let cleanup;

  const stream = new ReadableStream({
    start(controller) {
      // Send an immediate "connected" event so the client knows the stream is live
      try {
        controller.enqueue(sseChunk({ type: 'connected', roomId }));
      } catch { return; }

      // Forward room events to this SSE client
      const listener = async (payload) => {
        try {if(!await allowed()){cleanup?.();return;}controller.enqueue(sseChunk(payload));} catch {cleanup?.();}
      };
      chatEmitter.on(`room:${roomId}`, listener);

      // Heartbeat every 25 s to prevent proxy/CDN timeouts
      const heartbeat = setInterval(async () => {
        try {if(!await allowed()){cleanup?.();return;}controller.enqueue(sseChunk({type:'ping'}));} catch {cleanup?.();}
      }, 25_000);

      cleanup = () => {
        clearInterval(heartbeat);
        chatEmitter.off(`room:${roomId}`, listener);
        try { controller.close(); } catch { /* already closed */ }
      };

      // Abort when client disconnects
      req.signal.addEventListener('abort', cleanup);
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type':  'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection':    'keep-alive',
      'X-Accel-Buffering': 'no',      // disable nginx response buffering
    },
  });
}
