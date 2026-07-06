import { db, json, stripPwd } from '@/lib/api-helpers';
import { logAudit, ipFromReq } from '@/lib/audit';
import { getUserFromRequest } from '@/lib/jwt';
import { requireModerator } from '@/lib/rbac';

/** Preserves existing moderation privilege model: admin role OR isModerator flag. */
async function requireAdminOrModerator(req, D) {
  const user = await getUserFromRequest(req, D);
  if (user && (user.role === 'admin' || user.isModerator)) return user;
  return null;
}

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const D = await db();
    const moderator = await requireModerator(req, D);
    // Only admins/subAdmins/moderators (per RBAC forum.moderate) may see removed posts.
    const includeRemoved = !!moderator && searchParams.get('includeRemoved') === '1';
    let post = await D.collection('forum_posts').findOne({ id });
    if (!post) return json({ error: 'not found' }, 404);
    if (post.isRemoved && !includeRemoved) return json({ error: 'not found' }, 404);
    // The deprecated 'disputes' forum category is normalized to 'help' on read.
    if (post.category === 'disputes') post = { ...post, category: 'help' };
    const comments = await D.collection('forum_comments').find({ postId: id }).sort({ createdAt: 1 }).toArray();
    return json({ ...stripPwd(post), comments: comments.map(stripPwd), likeCount: (post.likes || []).length, reportCount: (post.reports || []).length });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

/**
 * PATCH /api/forum/posts/[id]   (admin / moderator)
 *   body: { action: 'remove' | 'restore' | 'pin' | 'unpin' | 'clearReports', reason? }
 */
export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const admin = await requireAdminOrModerator(req, D);
    if (!admin) return json({ error: 'admin only' }, 403);

    const body = await req.json().catch(() => ({}));
    const action = (body.action || '').toString();
    const post = await D.collection('forum_posts').findOne({ id });
    if (!post) return json({ error: 'not found' }, 404);

    let patch = { updatedAt: new Date() };
    let auditAction = '';
    let before = {};
    let after = {};

    if (action === 'remove') {
      patch.isRemoved = true;
      patch.removedAt = new Date();
      patch.removedBy = admin.id;
      patch.removeReason = (body.reason || '').toString().slice(0, 500);
      auditAction = 'forum.post.remove';
      before = { isRemoved: !!post.isRemoved };
      after = { isRemoved: true, reason: patch.removeReason };
    } else if (action === 'restore') {
      patch.isRemoved = false;
      patch.removedAt = null;
      patch.removedBy = null;
      patch.removeReason = '';
      auditAction = 'forum.post.restore';
      before = { isRemoved: !!post.isRemoved };
      after = { isRemoved: false };
    } else if (action === 'pin') {
      patch.isPinned = true;
      auditAction = 'forum.post.pin';
      before = { isPinned: !!post.isPinned };
      after = { isPinned: true };
    } else if (action === 'unpin') {
      patch.isPinned = false;
      auditAction = 'forum.post.unpin';
      before = { isPinned: !!post.isPinned };
      after = { isPinned: false };
    } else if (action === 'clearReports') {
      patch.isReported = false;
      patch.reports = [];
      patch.reportCount = 0;
      auditAction = 'forum.post.clear_reports';
      before = { reportCount: (post.reports || []).length };
      after = { reportCount: 0 };
    } else {
      return json({ error: 'unknown action' }, 400);
    }

    await D.collection('forum_posts').updateOne({ id }, { $set: patch });

    await logAudit(D, {
      actorId: admin.id, actorRole: admin.role,
      action: auditAction,
      target: { type: 'forum_post', id, title: post.title?.slice(0, 80) },
      before, after,
      ip: ipFromReq(req), ua: req.headers.get('user-agent') || '',
    });

    const updated = await D.collection('forum_posts').findOne({ id });
    return json({ ok: true, post: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

/**
 * DELETE /api/forum/posts/[id]   (admin / moderator)
 *   Hard-deletes the post + its comments + audit-logs.
 */
export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const admin = await requireAdminOrModerator(req, D);
    if (!admin) return json({ error: 'admin only' }, 403);

    const post = await D.collection('forum_posts').findOne({ id });
    if (!post) return json({ error: 'not found' }, 404);

    await D.collection('forum_posts').deleteOne({ id });
    await D.collection('forum_comments').deleteMany({ postId: id });

    await logAudit(D, {
      actorId: admin.id, actorRole: admin.role,
      action: 'forum.post.delete',
      target: { type: 'forum_post', id, title: post.title?.slice(0, 80) },
      before: { reportCount: (post.reports || []).length, category: post.category },
      ip: ipFromReq(req), ua: req.headers.get('user-agent') || '',
    });

    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
