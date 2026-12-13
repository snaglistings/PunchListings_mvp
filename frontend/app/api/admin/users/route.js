import {currentPolicies,acceptanceStatus} from '@/lib/legal-policies.mjs';
/**
 * GET /api/admin/users   — list all users (admin only)
 * ?search=&role=&limit=500
 */
import { db, json, stripPwd } from '@/lib/api-helpers';
import { requireAdmin, requireAdminOrSubAdmin } from '@/lib/rbac';
import { normalizePhone } from '@/lib/account-verification.mjs';

const MAX_DIAGNOSTIC_PAGE_SIZE = 250;

async function phoneMismatchPage(D, { after, limit }) {
  const idFilter = { $type: 'string', $ne: '' };
  if (after) idFilter.$gt = after;
  const userRows = await D.collection('users')
    .find(
      { role: 'client', id: idFilter },
      { projection: { _id: 0, id: 1, name: 1, email: 1, phone: 1 } }
    )
    .sort({ id: 1 })
    .limit(limit + 1)
    .toArray();

  const hasMore = userRows.length > limit;
  const users = userRows.slice(0, limit);
  if (hasMore && users.at(-1)?.id === userRows[limit]?.id) {
    return { status: 409, error: 'Account identity requires reconciliation' };
  }

  const usersById = new Map();
  for (const user of users) {
    usersById.set(user.id, (usersById.get(user.id) || 0) + 1);
  }
  const ambiguousAccountIds = new Set(
    [...usersById].filter(([, count]) => count > 1).map(([id]) => id)
  );
  const clientIds = [...usersById.keys()];
  const profiles = clientIds.length
    ? await D.collection('client_profiles')
      .find(
        { userId: { $in: clientIds } },
        { projection: { _id: 0, userId: 1, phone: 1 } }
      )
      .toArray()
    : [];
  const profilesByUserId = new Map();
  for (const profile of profiles) {
    const current = profilesByUserId.get(profile.userId) || [];
    current.push(profile);
    profilesByUserId.set(profile.userId, current);
  }

  const mismatches = [];
  let ambiguousProfileCount = 0;
  for (const user of users) {
    if (usersById.get(user.id) !== 1) {
      continue;
    }
    const matchingProfiles = profilesByUserId.get(user.id) || [];
    if (matchingProfiles.length !== 1) {
      if (matchingProfiles.length > 1) ambiguousProfileCount++;
      continue;
    }

    const accountPhone = normalizePhone(user.phone);
    const profilePhone = normalizePhone(matchingProfiles[0].phone);
    if (accountPhone === profilePhone) continue;

    mismatches.push({
      clientId: user.id,
      name: typeof user.name === 'string' ? user.name : null,
      email: typeof user.email === 'string' ? user.email : null,
      mismatchType: accountPhone && profilePhone
        ? 'different'
        : accountPhone ? 'account_only' : 'profile_only',
    });
  }

  return {
    status: 200,
    report: {
      readOnly: true,
      scanned: users.length,
      mismatches,
      mismatchCount: mismatches.length,
      ambiguousAccountCount: ambiguousAccountIds.size,
      ambiguousProfileCount,
      hasMore,
      nextAfter: hasMore ? users.at(-1)?.id ?? null : null,
    },
  };
}

export async function GET(req) {
  try {
    const D = await db();
    const { searchParams } = new URL(req.url);
    const diagnostic = searchParams.get('diagnostics');
    if (diagnostic !== null) {
      if (!await requireAdmin(req, D)) return json({ error: 'forbidden' }, 403);
      if (diagnostic !== 'phone-mismatches') return json({ error: 'Invalid diagnostic' }, 400);

      const after = searchParams.get('after') || '';
      const rawLimit = searchParams.get('limit') || '100';
      if (after.length > 128 || !/^\d+$/.test(rawLimit)) {
        return json({ error: 'Invalid diagnostic page' }, 400);
      }
      const limit = Number(rawLimit);
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_DIAGNOSTIC_PAGE_SIZE) {
        return json({ error: 'Invalid diagnostic page' }, 400);
      }

      try {
        const result = await phoneMismatchPage(D, { after, limit });
        if (result.status !== 200) return json({ error: result.error }, result.status);
        return Response.json(result.report, { headers: { 'Cache-Control': 'no-store' } });
      } catch {
        return json({ error: 'Phone mismatch diagnostics unavailable' }, 503);
      }
    }

    if (!await requireAdminOrSubAdmin(req, D)) return json({ error: 'forbidden' }, 403);
    const search = (searchParams.get('search') || '').trim();
    const role   = (searchParams.get('role') || '').trim();
    const rawLimit=Number.parseInt(searchParams.get('limit')||'500',10);
    const limit=Number.isFinite(rawLimit)?Math.min(1000,Math.max(1,rawLimit)):500;
    if(search.length>100|| (role&&!['admin','subAdmin','moderator','pro','client'].includes(role)))return json({error:'Invalid search filter'},400);
    const literal=search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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
