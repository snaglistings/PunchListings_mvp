/**
 * GET /api/categories
 * Returns all service categories ordered by `order` field.
 */
import { db, json } from '@/lib/api-helpers';

export async function GET() {
  try {
    const D = await db();
    const cats = await D.collection('categories').find({}).sort({ order: 1 }).toArray();
    return json(cats.map(({ _id, ...c }) => c));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
