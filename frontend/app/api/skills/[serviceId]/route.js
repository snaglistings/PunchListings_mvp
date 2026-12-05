/**
 * GET /api/skills/[serviceId]
 * Returns the skills that belong to one service (resolved by id OR slug),
 * active only by default, ordered by displayOrder then name.
 * Pass ?all=1 to include inactive skills.
 */
import { db, json } from '@/lib/api-helpers';
import { listSkills } from '@/lib/taxonomy';

export async function GET(req, { params }) {
  try {
    const { serviceId } = await params;
    const D = await db();
    const svc = await D.collection('services').findOne({ $or: [{ id: serviceId }, { slug: serviceId }] });
    if (!svc) return json({ error: 'service not found' }, 404);
    const rows = await listSkills(D, {
      serviceId: svc.id,
      activeOnly: new URL(req.url).searchParams.get('all') !== '1',
    });
    return json(rows);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
