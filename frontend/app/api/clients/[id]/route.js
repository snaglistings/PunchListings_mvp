import { db, json, stripPwd } from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';

// id can be profile.id or user.id (userId)
export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const profile = await D.collection('client_profiles').findOne({ $or: [{ id }, { userId: id }] });
    const actor=await getUserFromRequest(req,D);
    if(!actor)return json({error:'unauthorized'},401);
    if(!profile||!(actor.role==='client'&&actor.id===profile.userId))return json({error:'not found'},404);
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

    const profile = await D.collection('client_profiles').findOne({ $or: [{ id }, { userId: id }] });
    const actor=await getUserFromRequest(req,D);
    if(!actor)return json({error:'unauthorized'},401);
    if(!profile||!(actor.role==='client'&&actor.id===profile.userId))return json({error:'not found'},404);

    const update = { updatedAt: new Date() };
    for(const key of ['firstName','lastName','street','address2','city','state','zipcode','inspirationImages','favorites','moodboard'])if(body[key]!==undefined)update[key]=body[key];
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
    // Phone and verification flags may only be changed by the verification endpoint.
    if (Object.keys(userPatch).length) {
      await D.collection('users').updateOne({ id: profile.userId }, { $set: userPatch });
    }

    const updated = await D.collection('client_profiles').findOne({ id: profile.id });
    return json({ ok: true, profile: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
