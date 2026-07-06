import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';
import { requireModerator } from '@/lib/rbac';

const FORUM_CATEGORIES = ['general', 'tips', 'pricing', 'showcase', 'help'];

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category');
    const reportedOnly = searchParams.get('reportedOnly') === '1';
    const D = await db();
    const moderator = await requireModerator(req, D);
    // Only admins/subAdmins/moderators may see removed or legacy-disputes posts.
    const includeRemoved = !!moderator && searchParams.get('includeRemoved') === '1';
    const includeLegacy = !!moderator && searchParams.get('includeLegacy') === '1';
    const filter = {};
    // The deprecated 'disputes' forum category is treated as 'help' for reads.
    const effectiveCategory = category === 'disputes' ? 'help' : category;
    if (effectiveCategory && effectiveCategory !== 'all') {
      filter.category = effectiveCategory;
    } else if (!includeLegacy) {
      // Legacy 'disputes' forum category is no longer exposed publicly. After
      // existing posts are migrated to 'help', this filter becomes a safety belt.
      filter.category = { $ne: 'disputes' };
    }
    if (reportedOnly) filter.isReported = true;
    if (!includeRemoved) filter.isRemoved = { $ne: true };
    const posts = await D.collection('forum_posts').find(filter).sort({ isPinned: -1, createdAt: -1 }).toArray();
    return json(posts.map(p => ({
      ...stripPwd(p),
      likeCount: (p.likes || []).length,
      reportCount: (p.reports || []).length,
    })));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { authorId, authorName, authorRole, category, title, body: bodyText } = body;
    if (!title || !bodyText) return json({ error: 'title and body required' }, 400);
    const normalizedCategory = FORUM_CATEGORIES.includes(category) ? category : 'general';
    const D = await db();
    const post = {
      id: uuidv4(), authorId: authorId || null, authorName: authorName || 'Anonymous',
      authorRole: authorRole || 'client', category: normalizedCategory,
      title, body: bodyText, likes: [], commentCount: 0, isPinned: false, createdAt: new Date()
    };
    await D.collection('forum_posts').insertOne(post);
    return json({ ok: true, post: { ...stripPwd(post), likeCount: 0 } });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
