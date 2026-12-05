import { db, json } from '@/lib/api-helpers';

export async function POST(req, { params }) {
  try {
    const { id: postId } = await params;
    const body = await req.json();
    const { userId } = body;
    const D = await db();
    const post = await D.collection('forum_posts').findOne({ id: postId });
    if (!post) return json({ error: 'not found' }, 404);
    const liked = (post.likes || []).includes(userId);
    if (liked) await D.collection('forum_posts').updateOne({ id: postId }, { $pull: { likes: userId } });
    else await D.collection('forum_posts').updateOne({ id: postId }, { $addToSet: { likes: userId } });
    return json({ ok: true, liked: !liked });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
