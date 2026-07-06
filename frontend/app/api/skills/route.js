/**
 * GET /api/skills
 * Returns skills, optionally filtered by ?categoryId=<id> or ?categorySlug=<slug>.
 */
import { db, json } from '@/lib/api-helpers';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const categoryId   = searchParams.get('categoryId');
    const categorySlug = searchParams.get('categorySlug');

    const D = await db();
    const filter = {};
    if (categoryId)   filter.categoryId   = categoryId;
    if (categorySlug) filter.categorySlug = categorySlug;

    const skills = await D.collection('skills')
      .find(filter)
      .sort({ name: 1 })
      .collation({ locale: 'en', strength: 2 })  // case-insensitive sort
      .toArray();
    return json(skills.map(({ _id, ...s }) => s));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
