import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {isAdmin,ownedProfile,ownsJob,publicJob,publicLead,canSeeLead,profilePatch,publicProfile} from '@/lib/core-integrity.mjs';
import {settingsPatch} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';

export async function GET() {
  try {
    const D = await db();
    const s = await D.collection('settings').findOne({ id: 'global' });
    return json(stripPwd(s));
  } catch (err) {
    console.warn('[settings] read failed',err?.name);
    return json({error:'Site settings temporarily unavailable'},503);
  }
}

export async function PUT(req) {
  try {
    const body = await req.json();
    const D = await db();
    if(!isAdmin(await actorFrom(req,D)))return json({error:'forbidden'},403);
    const current=await D.collection('settings').findOne({id:'global'});
    let update;try{update={...settingsPatch(body,current),updatedAt:new Date()};}catch{return json({error:'invalid settings'},400);}
    delete update._id; delete update.id;
    await D.collection('settings').updateOne({ id: 'global' }, { $set: update }, { upsert: true });
    const s = await D.collection('settings').findOne({ id: 'global' });
    return json(stripPwd(s));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
