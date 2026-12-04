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
    const limit  = Math.min(1000, Math.max(1, parseInt(searchParams.get('limit') || '500', 10)));

    const filter = {};
    if (role) filter.role = role;
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
      ];
    }

    const users = await D.collection('users').find(filter, { projection: { _id: 0, password: 0 } })
      .sort({ createdAt: -1 }).limit(limit).toArray();
    const policies=await currentPolicies(D);
    return json(users.map(({policyAcceptanceHistory,...u})=>({...u,policyStatus:acceptanceStatus(u,policies)})));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
