import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function POST(req, { params }) {
  try {
    const { id: postId } = await params;
    const body = await req.json();
    const { authorId, authorName, text } = body;
    if (!text?.trim()) return json({ error: 'text required' }, 400);
    const D = await db();
    const comment = { id: uuidv4(), postId, authorId: authorId || null, authorName: authorName || 'Anonymous', text: text.trim(), likes: [], createdAt: new Date() };
    await D.collection('forum_comments').insertOne(comment);
    await D.collection('forum_posts').updateOne({ id: postId }, { $inc: { commentCount: 1 } });
    return json({ ok: true, comment: stripPwd(comment) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
