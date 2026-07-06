/**
 * POST /api/forum/posts/[id]/report
 *   body: { userId, reason? }
 *
 * Flags a forum post for moderation. Idempotent per (postId, userId) —
 * a user can only report a post once.
 *
 * Sets:
 *   isReported: true
 *   reports: [{ userId, reason, at }]
 *   reportCount: <number>
 */
import { db, json } from '@/lib/api-helpers';

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const userId = (body.userId || '').toString();
    const reason = (body.reason || '').toString().slice(0, 500);
    if (!userId) return json({ error: 'userId required' }, 400);

    const D = await db();
    const post = await D.collection('forum_posts').findOne({ id });
    if (!post) return json({ error: 'not found' }, 404);

    const reports = Array.isArray(post.reports) ? post.reports : [];
    if (reports.some(r => r.userId === userId)) {
      return json({ ok: true, alreadyReported: true, reportCount: reports.length });
    }
    const entry = { userId, reason, at: new Date() };
    const next = [...reports, entry];
    await D.collection('forum_posts').updateOne(
      { id },
      { $set: { isReported: true, reports: next, reportCount: next.length, updatedAt: new Date() } }
    );
    return json({ ok: true, reportCount: next.length });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
