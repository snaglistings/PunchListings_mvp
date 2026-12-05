/**
 * POST /api/chat/rooms/[roomId]/typing
 *
 * Broadcasts a typing indicator to all SSE subscribers in a room.
 * Body: { userId, userName, typing: true|false }
 * Not persisted to DB — ephemeral signal only.
 */

import { json } from '@/lib/api-helpers';
import { broadcastToRoom } from '@/lib/chat-events';

export const dynamic = 'force-dynamic';

export async function POST(req, { params }) {
  try {
    const { roomId } = await params;
    const { userId, userName, typing } = await req.json();
    if (!userId || !roomId) return json({ error: 'userId and roomId required' }, 400);
    broadcastToRoom(roomId, {
      type: typing ? 'typing' : 'stop_typing',
      userId,
      userName: userName || 'Someone',
    });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
