/**
 * GET /api/industries
 * Returns industries (active only by default), ordered by displayOrder.
 * Pass ?all=1 to include inactive industries.
 */
import { db, json } from '@/lib/api-helpers';
import { listIndustries } from '@/lib/taxonomy';

export async function GET(req) {
  try {
    const D = await db();
    const activeOnly = new URL(req.url).searchParams.get('all') !== '1';
    const rows = await listIndustries(D, { activeOnly });
    return json(rows);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
