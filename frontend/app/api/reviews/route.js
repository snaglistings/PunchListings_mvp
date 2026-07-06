import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const D = await db();
    const filter = {};
    if (searchParams.get('proId')) filter.proId = searchParams.get('proId');
    if (searchParams.get('authorId')) filter.authorId = searchParams.get('authorId');
    const reviews = await D.collection('reviews').find(filter).sort({ createdAt: -1 }).toArray();
    return json(reviews.map(stripPwd));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { proId, authorId, author, rating, comment } = body || {};
    if (!proId || !rating || !comment) return json({ error: 'proId, rating, comment required' }, 400);
    const D = await db();
    const existing = authorId ? await D.collection('reviews').findOne({ proId, authorId }) : null;
    if (existing) return json({ error: 'Already reviewed this pro' }, 409);
    const review = { id: uuidv4(), proId, authorId: authorId || null, author: author || 'Anonymous', rating: Number(rating), comment, createdAt: new Date() };
    await D.collection('reviews').insertOne(review);
    // $group pipeline replaces full find()+reduce — only one round trip, no docs over the wire
    const [agg] = await D.collection('reviews').aggregate([
      { $match: { proId } },
      { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } }
    ]).toArray();
    const avgRating = agg ? agg.avg : Number(rating);
    const reviewsCount = agg ? agg.count : 1;
    await D.collection('pro_profiles').updateOne(
      { id: proId },
      { $set: { rating: Math.round(avgRating * 10) / 10, reviewsCount } }
    );
    const pro = await D.collection('pro_profiles').findOne({ id: proId });
    if (pro) await D.collection('notifications').insertOne({
      id: uuidv4(), userId: pro.userId, type: 'review',
      title: 'New review posted',
      body: `${author} gave you ${rating} stars`,
      link: `/pro/${proId}`, read: false, createdAt: new Date()
    });
    return json({ ok: true, review });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
