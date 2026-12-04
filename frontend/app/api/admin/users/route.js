import {currentPolicies,acceptanceStatus} from '@/lib/legal-policies.mjs';
/**
 * GET /api/admin/users   — list all users (admin only)
 * ?search=&role=&limit=500
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';

export async function GET(req) {
  try {
    const D = await db();
    if (!await requireAdminOrSubAdmin(req, D)) return json({ error: 'forbidden' }, 403);

    const { searchParams } = new URL(req.url);
    const search = (searchParams.get('search') || '').trim();
    const role   = (searchParams.get('role') || '').trim();
    const rawLimit=Number.parseInt(searchParams.get('limit')||'500',10);
    const limit=Number.isFinite(rawLimit)?Math.min(1000,Math.max(1,rawLimit)):500;
    if(search.length>100|| (role&&!['admin','subAdmin','moderator','pro','client'].includes(role)))return json({error:'Invalid search filter'},400);
    const literal=search.replace(/[.*+?^${}()|[\]\\]/g,'\\const limit  = Math.min(1000, Math.max(1, parseInt(searchParams.get('limit') || '500', 10)));');

    const filter = {};
    if (role) filter.role = role;
    if (search) {
      filter.$or = [
        { name: { $regex: literal, $options: 'i' } },
        { email: { $regex: literal, $options: 'i' } },
      ];
    }

    const fields=['id','name','email','role','phone','status','isModerator','createdAt'];
    const users = await D.collection('users').find(filter, { projection: { _id:0,...Object.fromEntries([...fields,'acceptedTos','acceptedPrivacy','acceptedGuidelines'].map(k=>[k,1])) } })
      .sort({ createdAt: -1 }).limit(limit).toArray();
    const policies=await currentPolicies(D);
    return Response.json(users.map(u=>({...Object.fromEntries(fields.map(k=>[k,u[k]??null])),policyStatus:acceptanceStatus(u,policies)})),{headers:{'Cache-Control':'no-store'}});
  } catch (err) {
    return json({ error: 'User search unavailable' }, 500);
  }
}
