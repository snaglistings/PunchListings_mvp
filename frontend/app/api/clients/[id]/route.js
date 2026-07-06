import { db, json, stripPwd } from '@/lib/api-helpers';
import { getDb } from '@/lib/mongodb';

// id can be profile.id or user.id (userId)
export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const profile = await D.collection('client_profiles').findOne({ $or: [{ id }, { userId: id }] });
    if (!profile) return json({ error: 'not found' }, 404);
    return json(stripPwd(profile));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

// PUT /api/clients/[id]
// Accepts all client schema fields; propagates name/phone back to users record
export async function PUT(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    const rawDb = await getDb();

    const profile = await D.collection('client_profiles').findOne({ $or: [{ id }, { userId: id }] });
    if (!profile) return json({ error: 'not found' }, 404);

    const update = { ...body, updatedAt: new Date() };
    delete update._id; delete update.id; delete update.userId;

    // inspirationImages must be an array
    if (update.inspirationImages !== undefined && !Array.isArray(update.inspirationImages)) {
      update.inspirationImages = [];
    }

    await D.collection('client_profiles').updateOne({ id: profile.id }, { $set: update });

    // Propagate display name + phone to users record
    const userPatch = {};
    if (body.firstName || body.lastName) {
      userPatch.name = `${body.firstName || ''} ${body.lastName || ''}`.trim();
    }
    if (body.phone) userPatch.phone = body.phone;
    if (Object.keys(userPatch).length) {
      await rawDb.collection('users').updateOne({ id: profile.userId }, { $set: userPatch });
    }

    const updated = await D.collection('client_profiles').findOne({ id: profile.id });
    return json({ ok: true, profile: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
