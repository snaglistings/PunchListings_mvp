import { db, json, stripPwd, homeProScore } from '@/lib/api-helpers';
import { requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { v4 as uuidv4 } from 'uuid';
import {profilePatch as safeProPatch,pick} from '@/lib/core-integrity.mjs';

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
  } catch (err) { return json({ error: 'Account operation failed' }, 500); }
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
    const actor=await reqAdmin(req,D);
    if(!actor)return json({error:'forbidden'},403);
    if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid request'},400);

    const user = await D.collection('users').findOne({ id });
    if (!user) return json({ error: 'not found' }, 404);

    // Delegated administrators may manage ordinary accounts, not staff or privilege grants.
    const staff=['admin','subAdmin','moderator'];
    const roles=[...staff,'pro','client'];
    if(actor.role!=='admin'&&(staff.includes(user.role)||(body.role!==undefined&&body.role!==user.role)||(body.isModerator!==undefined&&body.isModerator!==!!user.isModerator)))return json({error:'Privilege changes require a full administrator'},403);
    if(body.role!==undefined&&!roles.includes(body.role))return json({error:'Invalid role'},400);
    if(body.isModerator!==undefined&&typeof body.isModerator!=='boolean')return json({error:'Invalid moderator flag'},400);
    if(body.email!==undefined&&(typeof body.email!=='string'||body.email.length>254||!/^\S+@\S+\.\S+$/.test(body.email.trim())))return json({error:'Invalid email'},400);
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
      const emailLower = body.email.trim().toLowerCase();
      if (emailLower !== user.email) {
        const conflict = await D.collection('users').findOne({ email: emailLower, id: { $ne: id } });
        if (conflict) return json({ error: 'email already in use by another account' }, 409);
        userPatch.email = emailLower;
      }
    }

    const emailChanged=userPatch.email!==undefined&&userPatch.email!==user.email;
    const phoneChanged=userPatch.phone!==undefined&&userPatch.phone!==user.phone;
    if(emailChanged)Object.assign(userPatch,{verifiedEmail:false,verifiedEmailAt:null,verifiedEmailDestination:null});
    if(phoneChanged)Object.assign(userPatch,{verifiedPhone:false,verifiedPhoneAt:null,verifiedPhoneDestination:null});
    const privilegeChanged=(userPatch.role!==undefined&&userPatch.role!==user.role)||(userPatch.status!==undefined&&userPatch.status!==user.status)||(userPatch.isModerator!==undefined&&userPatch.isModerator!==user.isModerator);
    const changed=await D.collection('users').updateOne({id,role:user.role,email:user.email,tokenVersion:user.tokenVersion??null},{$set:userPatch,...(emailChanged||phoneChanged||privilegeChanged?{$inc:{tokenVersion:1}}:{})});
    if(!changed.matchedCount)return json({error:'Account changed; reload'},409);

    // ── profile record ────────────────────────────────────────────────
    // Only documented profile fields; no arbitrary database paths or balances.
    const profilePatch={updatedAt:new Date(),...(user.role==='pro'?safeProPatch(body):pick(body,['street','city','state','zip','zipcode','inspirationImages','avatarUrl','bio']))};
    if(emailChanged)Object.assign(profilePatch,{verifiedEmail:false,verifiedEmailAt:null,verifiedEmailDestination:null});
    if(phoneChanged)Object.assign(profilePatch,{verifiedPhone:false,verifiedPhoneAt:null,verifiedPhoneDestination:null});
    const hasProfileKeys = Object.keys(profilePatch).length > 1; // more than updatedAt

    if (user.role === 'pro') {
      const patch = { ...profilePatch };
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
      if (hasProfileKeys || userPatch.name) {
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
    return json({ error: 'Account operation failed' }, 500);
  }
}
