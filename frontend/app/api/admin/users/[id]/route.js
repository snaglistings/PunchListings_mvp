import { db, json, stripPwd, homeProScore } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { v4 as uuidv4 } from 'uuid';
import bcrypt from 'bcryptjs';

async function reqAdmin(req, D) { return requireAdminOrSubAdmin(req, D); }

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    if (!await reqAdmin(req, D)) return json({ error: 'forbidden' }, 403);
    const user = await D.collection('users').findOne({ id });
    if (!user) return json({ error: 'not found' }, 404);
    let profile = null;
    if (user.role === 'pro')    profile = await D.collection('pro_profiles').findOne({ userId: id });
    if (user.role === 'client') profile = await D.collection('client_profiles').findOne({ userId: id });
    return json({
      user: stripPwd(user),
      profile: profile ? { ...stripPwd(profile), ...(user.role === 'pro' ? { homeProScore: homeProScore(profile) } : {}) } : null
    });
  } catch (err) { return json({ error: err.message }, 500); }
}

// Top-level user fields admin may change
const USER_FIELDS = new Set(['name', 'firstName', 'lastName', 'email', 'phone', 'role', 'isModerator', 'status']);

// PUT /api/admin/users/[id]
// Admin can send user-level fields + profile-level fields in the same body
export async function PUT(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const D = await db();
    if (!await reqAdmin(req, D)) return json({ error: 'forbidden' }, 403);

    const user = await D.collection('users').findOne({ id });
    if (!user) return json({ error: 'not found' }, 404);

    // ── users record ──────────────────────────────────────────────────
    const userPatch = { updatedAt: new Date() };
    for (const key of USER_FIELDS) {
      if (body[key] !== undefined) userPatch[key] = body[key];
    }

    // Derive name from firstName+lastName when name not explicitly set
    if ((body.firstName || body.lastName) && !body.name) {
      userPatch.name = `${body.firstName || ''} ${body.lastName || ''}`.trim();
    }

    // Unique email check before committing
    if (body.email) {
      const emailLower = body.email.toLowerCase();
      if (emailLower !== user.email) {
        const conflict = await D.collection('users').findOne({ email: emailLower, id: { $ne: id } });
        if (conflict) return json({ error: 'email already in use by another account' }, 409);
        userPatch.email = emailLower;
        userPatch.emailVerified = false;
        userPatch.emailVerifiedAt = null;
      }
    }

    await D.collection('users').updateOne({ id }, { $set: userPatch });

    // ── profile record ────────────────────────────────────────────────
    // Collect every body key that's not a user-level or protected field
    const skip = new Set([...USER_FIELDS, 'password', '_id', 'id', 'userId']);
    const profilePatch = { updatedAt: new Date() };
    for (const [k, v] of Object.entries(body)) {
      if (!skip.has(k)) profilePatch[k] = v;
    }

    const hasProfileKeys = Object.keys(profilePatch).length > 1; // more than updatedAt

    if (user.role === 'pro') {
      const patch = { ...profilePatch };
      if (userPatch.emailVerified === false) { patch.email = userPatch.email; patch.verifiedEmail = false; }
      // Propagate ownerName from name change
      if (userPatch.name) patch.ownerName = userPatch.name;
      // sameAsHomeAddress logic
      if (patch.sameAsHomeAddress) {
        patch.businessStreet  = patch.street  ?? '';
        patch.businessCity    = patch.city    ?? '';
        patch.businessState   = patch.state   ?? '';
        patch.businessZipcode = patch.zipcode ?? '';
      }
      // Credential arrays
      for (const key of ['proInsurances', 'proLicenses', 'proCertificates']) {
        if (patch[key] !== undefined && !Array.isArray(patch[key])) patch[key] = [];
      }
      if (hasProfileKeys || userPatch.name || userPatch.emailVerified === false) {
        await D.collection('pro_profiles').updateOne({ userId: id }, { $set: patch });
      }
    } else if (user.role === 'client') {
      if (profilePatch.inspirationImages !== undefined && !Array.isArray(profilePatch.inspirationImages)) {
        profilePatch.inspirationImages = [];
      }
      if (hasProfileKeys) {
        await D.collection('client_profiles').updateOne({ userId: id }, { $set: profilePatch });
      }
    }

    // Return updated state
    const updatedUser = await D.collection('users').findOne({ id });
    let profile = null;
    if (user.role === 'pro')    profile = await D.collection('pro_profiles').findOne({ userId: id });
    if (user.role === 'client') profile = await D.collection('client_profiles').findOne({ userId: id });

    return json({
      ok: true,
      user: stripPwd(updatedUser),
      profile: profile ? { ...stripPwd(profile), ...(user.role === 'pro' ? { homeProScore: homeProScore(profile) } : {}) } : null
    });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
