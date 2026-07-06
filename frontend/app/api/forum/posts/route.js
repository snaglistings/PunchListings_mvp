import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category');
    const includeDisputes = searchParams.get('includeDisputes') === '1';
    const reportedOnly = searchParams.get('reportedOnly') === '1';
    const includeRemoved = searchParams.get('includeRemoved') === '1';
    const D = await db();
    const filter = {};
    if (category && category !== 'all') {
      filter.category = category;
    } else if (!includeDisputes) {
      // Disputes have their own dedicated /api/disputes flow — hide from public forum
      // unless explicitly requested (admin moderation view passes includeDisputes=1).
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
    const D = await db();
    const post = {
      id: uuidv4(), authorId: authorId || null, authorName: authorName || 'Anonymous',
      authorRole: authorRole || 'client', category: category || 'general',
      title, body: bodyText, likes: [], commentCount: 0, isPinned: false, createdAt: new Date()
    };
    await D.collection('forum_posts').insertOne(post);
    return json({ ok: true, post: { ...stripPwd(post), likeCount: 0 } });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
