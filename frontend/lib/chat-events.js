/**
 * chat-events.js
 *
 * Singleton in-memory EventEmitter for room-scoped real-time chat events.
 * Lives at module level so it persists across Next.js hot-reloads in dev.
 *
 * Events emitted per room:
 *   room:{roomId}  →  { type: 'message', message: {...} }
 *   room:{roomId}  →  { type: 'typing',  userId, userName }
 *   room:{roomId}  →  { type: 'stop_typing', userId }
 */

import { EventEmitter } from 'events';

const GLOBAL_KEY = '__pl_chat_emitter__';

function getEmitter() {
  if (typeof globalThis[GLOBAL_KEY] === 'undefined') {
    const ee = new EventEmitter();
    ee.setMaxListeners(500);          // allow many concurrent room subscribers
    globalThis[GLOBAL_KEY] = ee;
  }
  return globalThis[GLOBAL_KEY];
}

export const chatEmitter = getEmitter();

/** Broadcast a payload to all SSE subscribers in a room */
export function broadcastToRoom(roomId, payload) {
  chatEmitter.emit(`room:${roomId}`, payload);
}
