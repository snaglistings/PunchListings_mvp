import { db, json, stripPwd } from '@/lib/api-helpers';
import { ipFromReq } from '@/lib/audit';
import {v4 as uuidv4} from 'uuid';
import { getUserFromRequest } from '@/lib/jwt';
import { requireModerator } from '@/lib/rbac';
import {uniqueForumPost,forumPostFilter,forumPostView,forumCommentsFilter,forumCommentView,flushForumAudit} from '@/lib/forum-security.mjs';

/** Preserves existing moderation privilege model: admin role OR isModerator flag. */
async function requireAdminOrModerator(req, D) {
  const user = await getUserFromRequest(req, D);
  if (user && (['admin','subAdmin','moderator'].includes(user.role) || user.isModerator===true)) return user;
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
    let post = await uniqueForumPost(D,id,includeRemoved);
    if (!post) return json({ error: 'not found' }, 404);
    if (post.isRemoved && !includeRemoved) return json({ error: 'not found' }, 404);
    // The deprecated 'disputes' forum industry is normalized to 'help' on read.
    if (post.industry === 'disputes') post = { ...post, industry: 'help' };
    const comments = await D.collection('forum_comments').find(forumCommentsFilter(post)).sort({ createdAt: 1 }).toArray();
    return json({ ...forumPostView(stripPwd(post),!!moderator), commentCount:comments.length, comments: comments.map(forumCommentView) });
  } catch (err) {
    return json({ error: 'Forum operation failed' }, 500);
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
    const post=await uniqueForumPost(D,id,true);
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

    const event={id:uuidv4(),actorId:admin.id,actorRole:admin.role,action:auditAction,target:{type:'forum_post',id},postDocumentId:post._id,before,after,at:new Date(),ip:ipFromReq(req),ua:req.headers.get('user-agent')||''};
    const changed=await D.collection('forum_posts').updateOne({...forumPostFilter(post),deletedAt:null,updatedAt:post.updatedAt??null,'forumAuditPending.49':{$exists:false}},{$set:patch,$push:{forumAuditPending:event}});if(!changed.matchedCount)return json({error:'Post changed or audit backlog; reload'},409);
    const updated=await D.collection('forum_posts').findOne(forumPostFilter(post));
    if(!updated)return json({error:'Post changed; reload'},409);
    try{await flushForumAudit(D,updated);}catch{} // durable source remains recoverable
    return json({ok:true,post:forumPostView(stripPwd(updated),true)});
  } catch (err) {
    return json({ error: 'Forum operation failed' }, 500);
  }
}

/**
 * DELETE /api/forum/posts/[id]   (admin / moderator)
 *   Permanently hides the post and retains its exact historical/audit evidence.
 */
export async function DELETE(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const admin = await requireAdminOrModerator(req, D);
    if (!admin) return json({ error: 'admin only' }, 403);

    const post=await uniqueForumPost(D,id,true);
    if (!post) return json({ error: 'not found' }, 404);

    const at=new Date(),event={id:uuidv4(),actorId:admin.id,actorRole:admin.role,action:'forum.post.delete',target:{type:'forum_post',id},postDocumentId:post._id,before:{reportCount:(post.reports||[]).length,industry:post.industry},at,ip:ipFromReq(req),ua:req.headers.get('user-agent')||''};
    const removed=await D.collection('forum_posts').updateOne({...forumPostFilter(post),deletedAt:null,updatedAt:post.updatedAt??null,'forumAuditPending.49':{$exists:false}},{$set:{isRemoved:true,deletedAt:at,updatedAt:at},$push:{forumAuditPending:event}});if(!removed.matchedCount)return json({error:'Post changed or audit backlog; reload'},409);
    const saved=await D.collection('forum_posts').findOne(forumPostFilter(post));
    if(saved)try{await flushForumAudit(D,saved);}catch{} // no destructive cleanup of historical rows

    return json({ ok: true });
  } catch (err) {
    return json({ error: 'Forum operation failed' }, 500);
  }
}
