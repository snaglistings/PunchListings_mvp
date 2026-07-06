/**
 * POST /api/admin/impersonate — generate a short-lived impersonation token
 * Admin only. Returns a JWT scoped to the target user for preview purposes.
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { requireAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { signAccessToken } from '@/lib/jwt';

export async function POST(req) {
  try {
    const D = await db();
    const actor = await requireAdmin(req, D);
    if (!actor) return json({ error: 'admin only' }, 403);
    const { targetUserId } = await req.json();
    if (!targetUserId) return json({ error: 'targetUserId required' }, 400);
    const target = await D.collection('users').findOne({ id: targetUserId });
    if (!target) return json({ error: 'user not found' }, 404);
    if (target.role === 'admin') return json({ error: 'cannot impersonate another admin' }, 403);
    const token = signAccessToken({ ...target, _impersonatedBy: actor.id });
    await logAudit(D, {
      actorId: actor.id, actorRole: actor.role, action: 'admin.impersonate',
      target: { type: 'user', id: targetUserId, email: target.email, role: target.role },
      ip: ipFromReq(req), ua: req.headers.get('user-agent'),
    });
    return json({ ok: true, token, user: stripPwd(target), impersonatedBy: actor.id });
  } catch (err) { return json({ error: err.message }, 500); }
}
