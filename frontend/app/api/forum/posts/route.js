import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';
import { requireModerator } from '@/lib/rbac';
import {getUserFromRequest} from '@/lib/jwt';
import {forumPostView,forumPostCounts} from '@/lib/forum-security.mjs';

const FORUM_TOPICS = ['general', 'tips', 'pricing', 'showcase', 'help'];

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const industry = searchParams.get('industry');
    const reportedOnly = searchParams.get('reportedOnly') === '1';
    const D = await db();
    const moderator = await requireModerator(req, D);
    // Only admins/subAdmins/moderators may see removed or legacy-disputes posts.
    const includeRemoved = !!moderator && searchParams.get('includeRemoved') === '1';
    const includeLegacy = !!moderator && searchParams.get('includeLegacy') === '1';
    const filter = {deletedAt:null};
    // The deprecated 'disputes' forum industry is treated as 'help' for reads.
    const effectiveIndustry = industry === 'disputes' ? 'help' : industry;
    if (effectiveIndustry && effectiveIndustry !== 'all') {
      filter.industry = effectiveIndustry;
    } else if (!includeLegacy) {
      // Legacy 'disputes' forum industry is no longer exposed publicly. After
      // existing posts are migrated to 'help', this filter becomes a safety belt.
      filter.industry = { $ne: 'disputes' };
    }
    if (reportedOnly&&!moderator)return json({error:'forbidden'},403);
    if (reportedOnly) filter.isReported = true;
    if (!includeRemoved) filter.isRemoved = { $ne: true };
    const posts = await D.collection('forum_posts').find(filter).sort({ isPinned: -1, createdAt: -1 }).toArray();
    const counted=await forumPostCounts(D,posts);
    return json(counted.map(p=>forumPostView(stripPwd(p),!!moderator)));
  } catch (err) {
    return json({ error: 'Forum operation failed' }, 500);
  }
}

export async function POST(req) {
  try {
    const D=await db(),actor=await getUserFromRequest(req,D);if(!actor)return json({error:'unauthorized'},401);
    const body=await req.json().catch(()=>null);if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid post'},400);
    const {authorId,authorRole,industry,title,body:bodyText}=body;
    if((authorId!==undefined&&authorId!==actor.id)||(authorRole!==undefined&&authorRole!==actor.role))return json({error:'forbidden'},403);
    if(typeof title!=='string'||!title.trim()||title.length>300||typeof bodyText!=='string'||!bodyText.trim()||bodyText.length>20000)return json({error:'Valid title and body required'},400);
    const normalizedIndustry = FORUM_TOPICS.includes(industry) ? industry : 'general';
    const post = {
      id: uuidv4(), forumRecordVersion:1, authorId: actor.id, authorName: actor.name || 'Anonymous',
      authorRole: actor.role, industry: normalizedIndustry,
      title, body: bodyText, likes: [], commentCount: 0, isPinned: false, createdAt: new Date()
    };
    await D.collection('forum_posts').insertOne(post);
    return json({ ok: true, post: { ...stripPwd(post), likeCount: 0 } });
  } catch (err) {
    return json({ error: 'Forum operation failed' }, 500);
  }
}
