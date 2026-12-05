/**
 * POST /api/admin/broadcast — send a system message/notification to users
 *
 * Body: { subject, message, targetRole?: 'all'|'pro'|'client', targetIds?: string[] }
 */
import { db, json } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { v4 as uuidv4 } from 'uuid';

export async function POST(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const body = await req.json();
    const { subject, message, targetRole = 'all', targetIds = [], link = '/' } = body;
    if (!subject?.trim() || !message?.trim()) return json({ error: 'subject and message required' }, 400);

    // Build recipient list
    let users = [];
    if (targetIds?.length > 0) {
      users = await D.collection('users').find({ id: { $in: targetIds } }, { projection: { _id: 0, id: 1, optOut: 1 } }).toArray();
    } else {
      const roleFilter = targetRole !== 'all' ? { role: targetRole } : {};
      users = await D.collection('users').find(roleFilter, { projection: { _id: 0, id: 1, optOut: 1 } }).toArray();
    }

    // Respect opt-out
    const recipients = users.filter(u => !u.optOut);

    if (recipients.length === 0) return json({ ok: true, sent: 0, message: 'No eligible recipients' });

    const now = new Date();
    const notifDocs = recipients.map(u => ({
      id: uuidv4(), userId: u.id, type: 'broadcast',
      title: subject.trim(), body: message.trim(), link, read: false, createdAt: now,
    }));

    // Batch insert (max 500 at a time)
    const CHUNK = 500;
    for (let i = 0; i < notifDocs.length; i += CHUNK) {
      await D.collection('notifications').insertMany(notifDocs.slice(i, i + CHUNK));
    }

    await logAudit(D, {
      actorId: actor.id, actorRole: actor.role, action: 'admin.broadcast',
      target: { type: 'users', role: targetRole, count: notifDocs.length },
      after: { subject, sent: notifDocs.length },
      ip: ipFromReq(req), ua: req.headers.get('user-agent'),
    });

    return json({ ok: true, sent: notifDocs.length, targetRole, subject });
  } catch (err) { return json({ error: err.message }, 500); }
}

export async function GET(req) {
  try {
    const D = await db();
    const actor = await requireAdminOrSubAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);
    const history = await D.collection('audit_logs')
      .find({ action: 'admin.broadcast' }).sort({ at: -1 }).limit(50).toArray();
    return json(history.map(({ _id, ...h }) => h));
  } catch (err) { return json({ error: err.message }, 500); }
}
