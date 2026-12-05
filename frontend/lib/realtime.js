/**
 * lib/realtime.js
 *
 * Singleton in-memory pub/sub for lead-scoped realtime events.
 * Mirrors the pattern used by /lib/chat-events.js — survives Next.js hot reload
 * via globalThis attachment, ready to be swapped to Redis pub/sub later
 * without changing the call sites (same `emit` / `subscribe` API).
 *
 * Channels:
 *   pro:{proId}        → events targeted at one pro (lead_new, lead_revealed, lead_closed)
 *   global:leads       → fan-out feed for /admin and /map dashboards
 *
 * Payload shape:
 *   { type: 'lead_new' | 'lead_revealed' | 'lead_closed' | 'lead_assigned' | 'ping',
 *     lead, proId?, autoMatched?, at: ISO8601 }
 */

import { EventEmitter } from 'events';

const GLOBAL_KEY = '__pl_realtime_emitter__';

function getEmitter() {
  if (typeof globalThis[GLOBAL_KEY] === 'undefined') {
    const ee = new EventEmitter();
    ee.setMaxListeners(2000);
    globalThis[GLOBAL_KEY] = ee;
  }
  return globalThis[GLOBAL_KEY];
}

export const realtime = getEmitter();

/** Emit to one pro AND the global lead channel. */
export function publishLeadEvent(payload) {
  const enriched = { ...payload, at: payload.at || new Date().toISOString() };
  if (payload.proId) realtime.emit(`pro:${payload.proId}`, enriched);
  realtime.emit('global:leads', enriched);
  return enriched;
}

/** Subscribe to per-pro events. Returns an unsubscribe fn. */
export function subscribePro(proId, listener) {
  const ch = `pro:${proId}`;
  realtime.on(ch, listener);
  return () => realtime.off(ch, listener);
}

/** Subscribe to the global lead feed. */
export function subscribeGlobal(listener) {
  realtime.on('global:leads', listener);
  return () => realtime.off('global:leads', listener);
}
