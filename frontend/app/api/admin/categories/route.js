import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

// GET  /api/admin/categories  — list all
// POST /api/admin/categories  — create
// PUT  /api/admin/categories  — update (pass { id, ...fields })
// DELETE /api/admin/categories?id=xxx

async function requireAdmin(req) {
  const auth = req.headers.get('authorization') || '';
  const token = auth.replace('Bearer ', '');
  if (!token) return false;
  const { verifyToken } = await import('@/lib/jwt');
  const payload = verifyToken(token);  // synchronous; returns null on failure
  return payload?.role === 'admin';
}

export async function GET(req) {
  try {
    const D = await db();
    const cats = await D.collection('categories').find({}).sort({ name: 1 }).toArray();
    return json(cats.map(({ _id, ...c }) => c));
  } catch (e) { return json({ error: e.message }, 500); }
}

export async function POST(req) {
  if (!(await requireAdmin(req))) return json({ error: 'Forbidden' }, 403);
  try {
    const body = await req.json();
    const { name, slug, desc, icon } = body;
    if (!name || !slug) return json({ error: 'name and slug required' }, 400);
    const D = await db();
    if (await D.collection('categories').findOne({ slug }))
      return json({ error: 'Slug already exists' }, 409);
    const cat = { id: uuidv4(), name, slug, desc: desc || '', icon: icon || 'Grid', createdAt: new Date() };
    await D.collection('categories').insertOne(cat);
    return json({ ok: true, category: cat });
  } catch (e) { return json({ error: e.message }, 500); }
}

export async function PUT(req) {
  if (!(await requireAdmin(req))) return json({ error: 'Forbidden' }, 403);
  try {
    const body = await req.json();
    const { id, ...update } = body;
    if (!id) return json({ error: 'id required' }, 400);
    delete update._id;
    const D = await db();
    await D.collection('categories').updateOne({ id }, { $set: update });
    return json({ ok: true });
  } catch (e) { return json({ error: e.message }, 500); }
}

export async function DELETE(req) {
  if (!(await requireAdmin(req))) return json({ error: 'Forbidden' }, 403);
  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return json({ error: 'id required' }, 400);
    const D = await db();
    await D.collection('categories').deleteOne({ id });
    return json({ ok: true });
  } catch (e) { return json({ error: e.message }, 500); }
}
