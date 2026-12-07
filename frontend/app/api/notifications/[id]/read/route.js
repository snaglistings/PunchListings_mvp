import {getUserFromRequest as actorFrom} from '@/lib/jwt';

import { db, json } from '@/lib/api-helpers';

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const actor=await actorFrom(req,D);
    if(!actor)return json({error:'unauthorized'},401);
    if(typeof id!=='string'||!id.trim()||id.length>255)return json({error:'not found'},404);
    const c=D.collection('notifications'),row=await c.findOne({id,userId:actor.id});
    if(!row?._id||await c.findOne({id,userId:actor.id,_id:{$ne:row._id}}))return json({error:'not found'},404);
    const saved=await c.updateOne({_id:row._id,id,userId:actor.id},{$set:{read:true}});
    if(saved.matchedCount!==1)return json({error:'Notification changed; reload'},409);
    return json({ ok: true });
  } catch (err) {
    return json({ error: 'Notification update failed' }, 500);
  }
}
