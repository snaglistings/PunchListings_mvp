import {getUserFromRequest} from '@/lib/jwt';
import {isAdmin,ownsPro,ownedProfile,uniqueProfile} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const D = await db();
    const actor=await getUserFromRequest(req,D);
    if(!actor)return json({error:'unauthorized'},401);
    const filter = {};
    if(!isAdmin(actor)){
      if(actor.role==='client')filter.clientId=actor.id;
      else if(actor.role==='pro'){
        const pro=await ownedProfile(D,actor,actor.id);
        if(!pro)return json({error:'forbidden'},403);
        filter.proId=pro.id;
      }else return json({error:'forbidden'},403);
    }
    if (isAdmin(actor) && searchParams.get('clientId')) filter.clientId = searchParams.get('clientId');
    if (isAdmin(actor) && searchParams.get('proId')) filter.proId = searchParams.get('proId');
    const disputes = await D.collection('disputes').find(filter).sort({ createdAt: -1 }).toArray();
    return json(disputes.map(stripPwd));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { clientId, proId, leadId, subject, description } = body;
    if (!subject || !description) return json({ error: 'subject and description required' }, 400);
    const D = await db();
    const actor=await getUserFromRequest(req,D);
    if(!actor)return json({error:'unauthorized'},401);
    if(typeof leadId!=='string'||typeof clientId!=='string'||typeof proId!=='string')return json({error:'linked lead and parties required'},400);
    const lead=await D.collection('leads').findOne({id:leadId});
    if(!lead||lead._id==null||await D.collection('leads').findOne({id:leadId,_id:{$ne:lead._id}}))return json({error:'not found'},404);
    const pro=await uniqueProfile(D,proId);
    if(pro?.id!==proId)return json({error:'not found'},404);
    if(!lead||!pro||lead.clientId!==clientId||!(lead.assignedProId===proId||lead.revealedBy?.includes(proId)))return json({error:'not found'},404);
    if(!isAdmin(actor)&&!(actor.role==='client'&&actor.id===clientId)&&!ownsPro(actor,pro))return json({error:'not found'},404);
    const dispute = { id: uuidv4(), clientId: clientId || null, proId: proId || null, leadId: leadId || null, subject, description, status: 'open', resolution: '', createdAt: new Date() };
    await D.collection('disputes').insertOne(dispute);
    return json({ ok: true, dispute: stripPwd(dispute) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
