/**
 * GET /api/skills
 * Returns skills (active only by default), ordered by displayOrder then name.
 * Optional filters: ?serviceId / ?serviceSlug / ?industryId / ?industrySlug.
 * Pass ?all=1 to include inactive skills.
 */
import { db, json } from '@/lib/api-helpers';
import { listSkills } from '@/lib/taxonomy';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const D = await db();
    const rows = await listSkills(D, {
      serviceId: searchParams.get('serviceId') || undefined,
      serviceSlug: searchParams.get('serviceSlug') || undefined,
      industryId: searchParams.get('industryId') || undefined,
      industrySlug: searchParams.get('industrySlug') || undefined,
      activeOnly: searchParams.get('all') !== '1',
    });
    return json(rows);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
