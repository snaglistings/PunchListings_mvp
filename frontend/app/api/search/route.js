/**
 * GET /api/search?q=<query>
 * Relevance search across industries, services and skills.
 * Optional: ?limit=<n> (default 25, max 100), ?types=industry,service,skill.
 */
import { db, json } from '@/lib/api-helpers';
import { searchTaxonomy } from '@/lib/taxonomy';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get('q') || searchParams.get('query') || '';
    const limit = Math.min(parseInt(searchParams.get('limit'), 10) || 25, 100);
    const typesParam = searchParams.get('types');
    const types = typesParam ? typesParam.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
    const D = await db();
    const out = await searchTaxonomy(D, q, { limit, types });
    return json(out);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
