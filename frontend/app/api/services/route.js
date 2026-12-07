/**
 * GET /api/services
 * Returns services (active only by default), ordered by displayOrder.
 * Optional filters: ?industryId=<id> or ?industrySlug=<slug>.
 * Pass ?all=1 to include inactive services.
 */
import { db, json } from '@/lib/api-helpers';
import { listServices } from '@/lib/taxonomy';
import {validateServiceCatalog,catalogErrorStatus} from '@/lib/service-catalog.mjs';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const D = await db();
    const rows = await listServices(D, {
      industryId: searchParams.get('industryId') || undefined,
      industrySlug: searchParams.get('industrySlug') || undefined,
      activeOnly: searchParams.get('all') !== '1',
    });
    return json(validateServiceCatalog(rows));
  } catch (err) {
    console.error('[services catalog]',err?.name,err?.code);
    return json({ error: 'Service catalog unavailable' }, catalogErrorStatus(err));
  }
}
