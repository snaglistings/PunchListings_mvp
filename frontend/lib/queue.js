import { isBuildPhase, assertRuntime } from './build-safety.mjs';
/**
 * lib/queue.js
 *
 * In-process job queue with MongoDB persistence — drop-in shape for BullMQ.
 * Survives Next.js dev hot reload via globalThis. Swap to real BullMQ when
 * Redis is available by replacing this module — call sites stay identical.
 *
 * Persistence: every enqueued job is mirrored to `queue_jobs` so it survives
 * a server restart. On boot, pending jobs are reloaded and resumed.
 *
 * Usage:
 *   import { getQueue, registerWorker } from '@/lib/queue';
 *
 *   // producer
 *   const q = getQueue('push:dispatch');
 *   await q.add({ userId, title, body, url }, { delayMs: 0 });
 *
 *   // consumer (registered once at startup)
 *   registerWorker('push:dispatch', async (job) => {
 *     await sendPush(job.data);
 *   });
 */

import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '@/lib/mongodb';

const GLOBAL_KEY = '__pl_queue__';

function getStore() {
  if (typeof globalThis[GLOBAL_KEY] === 'undefined') {
    globalThis[GLOBAL_KEY] = {
      workers: new Map(),          // name → handler
      timers:  new Map(),          // jobId → timeoutId
      bus:     new EventEmitter(), // 'job:done', 'job:failed'
      booted:  false,
    };
    globalThis[GLOBAL_KEY].bus.setMaxListeners(500);
  }
  return globalThis[GLOBAL_KEY];
}

async function persistJob(job) {
  try {
    const D = await getDb();
    await D.collection('queue_jobs').updateOne(
      { id: job.id },
      { $set: job },
      { upsert: true }
    );
  } catch (err) {
    // Tolerate boot races — but keep a trace so silent failures aren't
    // truly silent. `console.warn` is intentional (not `error`) so it
    // doesn't trigger noisy alerting on benign cold-start collisions.
    console.warn('[queue] persistJob failed:', err?.message || err);
  }
}

async function markJob(jobId, patch) {
  try {
    const D = await getDb();
    await D.collection('queue_jobs').updateOne({ id: jobId }, { $set: patch });
  } catch (err) {
    console.warn(`[queue] markJob(${jobId}) failed:`, err?.message || err);
  }
}

async function runJob(job) {
  if (isBuildPhase()) return;
  const store = getStore();
  const handler = store.workers.get(job.name);
  if (!handler) {
    // No worker yet — keep the job pending; it'll resume when the worker registers.
    return;
  }
  try {
    await markJob(job.id, { status: 'active', startedAt: new Date() });
    const result = await handler(job);
    await markJob(job.id, { status: 'completed', completedAt: new Date(), result: result ?? null });
    store.bus.emit('job:done', job);
  } catch (err) {
    const attempts = (job.attempts || 0) + 1;
    const maxAttempts = job.maxAttempts || 3;
    if (attempts < maxAttempts) {
      const backoff = Math.min(60_000, 1000 * 2 ** attempts);
      await markJob(job.id, { status: 'pending', attempts, lastError: String(err?.message || err), nextRunAt: new Date(Date.now() + backoff) });
      scheduleJob({ ...job, attempts, runAt: Date.now() + backoff });
    } else {
      await markJob(job.id, { status: 'failed', attempts, lastError: String(err?.message || err), failedAt: new Date() });
      store.bus.emit('job:failed', job);
    }
  }
}

function scheduleJob(job) {
  if (isBuildPhase()) return;
  const store = getStore();
  const ms = Math.max(0, (job.runAt || Date.now()) - Date.now());
  // Clear any prior timer for this id
  const prior = store.timers.get(job.id);
  if (prior) clearTimeout(prior);
  const t = setTimeout(() => {
    store.timers.delete(job.id);
    runJob(job);
  }, ms);
  store.timers.set(job.id, t);
}

export function getQueue(name) {
  return {
    name,
    async add(data, opts = {}) {
      assertRuntime('Queue enqueue');
      const job = {
        id:           uuidv4(),
        name,
        data,
        status:       'pending',
        attempts:     0,
        maxAttempts:  opts.maxAttempts || 3,
        runAt:        Date.now() + (opts.delayMs || 0),
        createdAt:    new Date(),
      };
      await persistJob(job);
      scheduleJob(job);
      return { id: job.id };
    },
  };
}

export function registerWorker(name, handler) {
  if (isBuildPhase()) return () => {};
  const store = getStore();
  store.workers.set(name, handler);
  // Drain any queue_jobs that are pending for this worker (best-effort)
  drainPending(name).catch(() => {});
  return () => store.workers.delete(name);
}

async function drainPending(name) {
  if (isBuildPhase()) return;
  try {
    const D = await getDb();
    const pending = await D.collection('queue_jobs')
      .find({ name, status: 'pending' })
      .sort({ createdAt: 1 })
      .limit(500)
      .toArray();
    for (const p of pending) {
      const { _id, ...job } = p;
      scheduleJob(job);
    }
  } catch (err) {
    console.warn(`[queue] drainPending(${name}) failed:`, err?.message || err);
  }
}

export const queueBus = getStore().bus;
