import { db, json, stripPwd } from '@/lib/api-helpers';

export async function GET() {
  const D = await db();
  const s = await D.collection('settings').findOne({ id: 'global' });
  return json(stripPwd(s));
}

export async function PUT(req) {
  try {
    const body = await req.json();
    const D = await db();
    const update = { ...body, updatedAt: new Date() };
    delete update._id; delete update.id;
    await D.collection('settings').updateOne({ id: 'global' }, { $set: update }, { upsert: true });
    const s = await D.collection('settings').findOne({ id: 'global' });
    return json(stripPwd(s));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
