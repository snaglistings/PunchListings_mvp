/**
 * GET /api/skills
 * Returns skills, optionally filtered by ?industryId=<id> or ?industrySlug=<slug>.
 */
import { db, json } from '@/lib/api-helpers';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const industryId   = searchParams.get('industryId');
    const industrySlug = searchParams.get('industrySlug');

    const D = await db();
    const filter = {};
    if (industryId)   filter.industryId   = industryId;
    if (industrySlug) filter.industrySlug = industrySlug;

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
