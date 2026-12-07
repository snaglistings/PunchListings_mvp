/**
 * GET /api/services/[industryId]
 * Returns the services that belong to one industry (resolved by id OR slug),
 * active only by default, ordered by displayOrder. Pass ?all=1 for inactive.
 */
import { db, json } from '@/lib/api-helpers';
import { listServices } from '@/lib/taxonomy';
import {validateServiceCatalog,catalogErrorStatus} from '@/lib/service-catalog.mjs';

export async function GET(req, { params }) {
  try {
    const { industryId } = await params;
    const D = await db();
    const ind = await D.collection('industries').findOne({ $or: [{ id: industryId }, { slug: industryId }] });
    if (!ind) return json({ error: 'industry not found' }, 404);
    const rows = await listServices(D, {
      industryId: ind.id,
      activeOnly: new URL(req.url).searchParams.get('all') !== '1',
    });
    return json(validateServiceCatalog(rows));
  } catch (err) {
    console.error('[services catalog]',err?.name,err?.code);
    return json({error:'Service catalog unavailable'},catalogErrorStatus(err));
  }
}
