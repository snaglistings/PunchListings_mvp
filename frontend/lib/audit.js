/**
 * lib/audit.js
 *
 * Append-only audit log for admin & sensitive actions.
 * Backed by the `audit_logs` collection — kept simple so we don't need
 * an indirection layer when we later swap to an external SIEM.
 *
 *   await logAudit(D, { actorId, actorRole, action, target, before, after, ip })
 *
 * `action` examples:
 *   'coupon.create', 'coupon.delete', 'user.role_change',
 *   'forum.post.remove', 'user.suspend', 'dispute.resolve'
 */
import { v4 as uuidv4 } from 'uuid';

export async function logAudit(D, entry, { session, required = false } = {}) {
  try {
    const doc = {
      id: uuidv4(),
      actorId:   entry.actorId   || null,
      actorRole: entry.actorRole || 'unknown',
      action:    entry.action,
      target:    entry.target    || null,   // e.g. { type: 'coupon', id: '...' }
      before:    entry.before    || null,
      after:     entry.after     || null,
      ip:        entry.ip        || null,
      ua:        entry.ua        || null,
      at:        new Date(),
    };
    if (session) await D.collection('audit_logs').insertOne(doc, { session });
    else await D.collection('audit_logs').insertOne(doc);
    return doc;
  } catch (error) {
    if (required) throw error;
    /* never block business flow on audit failure */
  }
}

export function ipFromReq(req) {
  return (req.headers.get('x-forwarded-for') || '').split(',')[0].trim()
      || req.headers.get('x-real-ip')
      || 'unknown';
}
