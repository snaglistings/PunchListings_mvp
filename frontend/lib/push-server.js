/**
 * lib/push-server.js
 *
 * Server-side push dispatcher. Mock mode: writes to `push_logs` and an
 * in-app `notifications` row so the bell + Web-Notifications API surface
 * the message client-side (no FCM/APNs needed for dev).
 *
 * To swap in real FCM:
 *   - Replace the body of `deliver()` with the firebase-admin send call
 *   - Keep the same signature so the queue handler in queue-bootstrap.js
 *     does not change.
 *
 * Subscription record (per-user):
 *   { id, userId, endpoint, keys, ua, createdAt, lastSeenAt }
 *
 * One user can have many devices.
 */

import { v4 as uuidv4 } from 'uuid';
import { getDb } from '@/lib/mongodb';

export async function saveSubscription({ userId, endpoint, keys, ua }) {
  if (!userId) throw new Error('userId required');
  const D = await getDb();
  const existing = await D.collection('push_subscriptions').findOne({ userId, endpoint });
  if (existing) {
    const c=D.collection('push_subscriptions');
    if(existing._id==null||await c.findOne({userId,endpoint,_id:{$ne:existing._id}}))throw Error('Subscription identity requires review');
    const updated=await c.updateOne(
      { _id:existing._id,id:existing.id,userId,endpoint:existing.endpoint },
      { $set: { lastSeenAt: new Date(), ua: ua || existing.ua, keys: keys || existing.keys } }
    );
    if(updated.matchedCount!==1)throw Error('Subscription changed');
    return { id: existing.id, updated: true };
  }
  const doc = {
    id: uuidv4(),
    userId,
    endpoint: endpoint || `mock://${userId}/${uuidv4()}`,
    keys: keys || null,
    ua: ua || null,
    createdAt: new Date(),
    lastSeenAt: new Date(),
  };
  await D.collection('push_subscriptions').insertOne(doc);
  return { id: doc.id, updated: false };
}

export async function deleteSubscription({ userId, endpoint }) {
  const D = await getDb();
  const filter = endpoint ? { userId, endpoint } : { userId };
  const r = await D.collection('push_subscriptions').deleteMany(filter);
  return { deleted: r.deletedCount };
}

export async function deliver({ userId, title, body, url, data }) {
  // MOCK: we don't actually hit FCM. We:
  //   (1) write a push_log so we can audit it
  //   (2) ensure an in-app notification exists so the bell + foreground
  //       Notification API can light up via the existing client poller.
  const D = await getDb();
  const subs = await D.collection('push_subscriptions').find({ userId }).toArray();
  const log = {
    id: uuidv4(),
    userId,
    title,
    body,
    url: url || null,
    data: data || null,
    subscriptions: subs.length,
    dispatchedAt: new Date(),
    provider: 'mock',
  };
  await D.collection('push_logs').insertOne(log);

  // Always upsert a corresponding in-app notification (idempotent by dedupeKey)
  const dedupeKey = `push:${userId}:${title}:${body}`.slice(0, 200);
  await D.collection('notifications').updateOne(
    { dedupeKey },
    { $setOnInsert: {
        id: uuidv4(),
        userId,
        type: 'push',
        title,
        body,
        link: url || '/notifications',
        read: false,
        dedupeKey,
        createdAt: new Date(),
      } },
    { upsert: true }
  );
  return { delivered: subs.length, mock: true };
}
