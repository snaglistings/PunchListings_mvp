import { db, json, stripPwd, homeProScore } from '@/lib/api-helpers';
import { requireAdmin, requireAdminOrSubAdmin } from '@/lib/rbac';
import { logAudit, ipFromReq } from '@/lib/audit';
import { v4 as uuidv4 } from 'uuid';
import {profilePatch as safeProPatch,pick} from '@/lib/core-integrity.mjs';
import { normalizePhone } from '@/lib/account-verification.mjs';
import { withDatabaseTransaction } from '@/lib/mongodb';

async function reqAdmin(req, D) { return requireAdminOrSubAdmin(req, D); }
async function accountRecords(D,id,session){
 if(typeof id!=='string'||!id.trim())return {status:404};
  const users=D.collection('users');
  const queryOptions=session?{session}:undefined;
  const user=await users.findOne({id},queryOptions);
 if(!user)return {status:404};
  const duplicateOptions={projection:{_id:1},...(session?{session}:{})};
  if(!user._id||await users.findOne({id,_id:{$ne:user._id}},duplicateOptions))return {status:409};
 const collection=user.role==='pro'?'pro_profiles':user.role==='client'?'client_profiles':null;
 let profile=null;
 if(collection){
  const col=D.collection(collection);
   profile=await col.findOne({userId:id},queryOptions);
  if(profile&&(!profile._id||typeof profile.id!=='string'||!profile.id.trim()||
       await col.findOne({$or:[{userId:id},{id:profile.id}],_id:{$ne:profile._id}},duplicateOptions)))return {status:409};
 }
 return {status:200,user,profile,collection};
}
const profileIdentity=profile=>({_id:profile._id,id:profile.id,userId:profile.userId});
const snapshotField=(record,key)=>{
 if(!Object.hasOwn(record,key))return {[key]:{$exists:false}};
 if(record[key]===null)return {[key]:{$type:10}};
 return {[key]:record[key]};
};

class PhoneCorrectionConflict extends Error {
 constructor(){super('Phone correction record changed');this.code='PHONE_CORRECTION_STALE';}
}

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    if (!await reqAdmin(req, D)) return json({ error: 'forbidden' }, 403);
    const {status,user,profile}=await accountRecords(D,id);
    if(status!==200)return json({error:status===404?'not found':'Account identity requires reconciliation'},status);
    return json({
      user: stripPwd(user),
      profile: profile ? { ...stripPwd(profile), ...(user.role === 'pro' ? { homeProScore: homeProScore(profile) } : {}) } : null
    });
  } catch (err) { return json({ error: 'Account operation failed' }, 500); }
}

// PATCH /api/admin/users/[id] — full-admin-only, transactional client phone correction.
export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const D = await db();
    const actor = await requireAdmin(req, D);
    if (!actor) return json({ error: 'forbidden' }, 403);

    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: 'Invalid JSON request' }, 400);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some((key) => !['action', 'phone', 'identityConfirmed'].includes(key))
      || body.action !== 'correct-client-phone'
      || body.identityConfirmed !== true
      || typeof body.phone !== 'string') {
      return json({ error: 'Confirm the client identity and provide a valid phone number' }, 400);
    }
    const correctedPhone = normalizePhone(body.phone);
    if (!correctedPhone) return json({ error: 'Enter a valid phone number' }, 400);

    const result = await withDatabaseTransaction(D, async (session) => {
      const records = await accountRecords(D, id, session);
      if (records.status !== 200) {
        return {
          status: records.status,
          error: records.status === 404 ? 'Client account not found' : 'Account identity requires reconciliation',
        };
      }
      const { user, profile } = records;
      if (user.role !== 'client') return { status: 404, error: 'Client account not found' };
      if (!profile) return { status: 409, error: 'Client profile is missing; no records were changed' };

      const phoneConflict = await D.collection('users').findOne(
        {
          id: { $ne: id },
          verifiedPhone: true,
          verifiedPhoneDestination: correctedPhone,
        },
        { projection: { _id: 1 }, session },
      );
      if (phoneConflict) {
        return { status: 409, error: 'Phone number is already verified on another account' };
      }

      const previousAccountPhone = normalizePhone(user.phone);
      const previousProfilePhone = normalizePhone(profile.phone);
      if (previousAccountPhone === previousProfilePhone) {
        return { status: 409, error: 'Phone records are already aligned; rerun the diagnostic' };
      }

      const accountPhoneChanged = previousAccountPhone !== correctedPhone;
      const profilePhoneChanged = previousProfilePhone !== correctedPhone;
      const now = new Date();
      const userPatch = { phone: correctedPhone, updatedAt: now };
      const profilePatch = { phone: correctedPhone, updatedAt: now };
      const verificationFields = {
        verifiedPhone: false,
        verifiedPhoneAt: null,
        verifiedPhoneDestination: null,
      };
      if (accountPhoneChanged) Object.assign(userPatch, verificationFields);
      if (profilePhoneChanged) Object.assign(profilePatch, verificationFields);

      const userFilter = {
        _id: user._id,
        id,
        role: 'client',
        ...snapshotField(user, 'phone'),
        ...snapshotField(user, 'updatedAt'),
        ...snapshotField(user, 'tokenVersion'),
      };
      const updatedUser = await D.collection('users').updateOne(
        userFilter,
        { $set: userPatch, ...(accountPhoneChanged ? { $inc: { tokenVersion: 1 } } : {}) },
        { session },
      );
      if (updatedUser.matchedCount !== 1) throw new PhoneCorrectionConflict();

      const profileFilter = {
        ...profileIdentity(profile),
        ...snapshotField(profile, 'phone'),
        ...snapshotField(profile, 'updatedAt'),
      };
      const updatedProfile = await D.collection('client_profiles').updateOne(
        profileFilter,
        { $set: profilePatch },
        { session },
      );
      if (updatedProfile.matchedCount !== 1) throw new PhoneCorrectionConflict();

      await logAudit(D, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'client.phone.corrected',
        target: { type: 'client', id },
        before: {
          accountHadValidPhone: !!previousAccountPhone,
          profileHadValidPhone: !!previousProfilePhone,
        },
        after: {
          recordsAligned: true,
          accountVerificationReset: accountPhoneChanged,
          profileVerificationReset: profilePhoneChanged,
        },
        ip: ipFromReq(req),
        ua: req.headers.get('user-agent') || null,
      }, { session, required: true });

      return {
        status: 200,
        result: {
          ok: true,
          clientId: id,
          accountVerificationReset: accountPhoneChanged,
          profileVerificationReset: profilePhoneChanged,
        },
      };
    });

    return result.status === 200
      ? json(result.result)
      : json({ error: result.error }, result.status);
  } catch (error) {
    if (error?.code === 'PHONE_CORRECTION_STALE') {
      return json({ error: 'Account changed; rerun the diagnostic before retrying' }, 409);
    }
    return json({ error: 'Phone correction could not be safely completed' }, 503);
  }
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

    const {status,user,profile:originalProfile,collection}=await accountRecords(D,id);
    if(status!==200)return json({error:status===404?'not found':'Account identity requires reconciliation'},status);

    // Delegated administrators may manage ordinary accounts, not staff or privilege grants.
    const staff=['admin','subAdmin','moderator'];
    const roles=[...staff,'pro','client'];
    const ALLOWED_STATUSES = ['active', 'pending', 'suspended', 'banned', 'inactive'];
    if(actor.role!=='admin'&&(staff.includes(user.role)||(body.role!==undefined&&body.role!==user.role)||(body.isModerator!==undefined&&body.isModerator!==!!user.isModerator)))return json({error:'Privilege changes require a full administrator'},403);
    if(body.role!==undefined&&!roles.includes(body.role))return json({error:'Invalid role'},400);
    if(body.status!==undefined&&!ALLOWED_STATUSES.includes(body.status))return json({error:'Invalid status'},400);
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
    let approvalEvent = null;
    if(user.role==='pro'&&user.status==='pending'&&userPatch.status==='active'&&(userPatch.role??user.role)==='pro'){
      if(!originalProfile||emailChanged)return json({error:'Approve the existing professional profile and unchanged email separately'},409);
      const approvalAt = new Date();
      const approvalRevision = uuidv4();
      approvalEvent = { revision: approvalRevision, at: approvalAt };
      Object.assign(userPatch,{approvalEmailIntent:{version:1,revision:approvalRevision,at:approvalAt,approvedBy:actor.id,role:'pro',destination:user.email,profileId:originalProfile.id,profileDocumentId:originalProfile._id,tokenVersion:(user.tokenVersion??0)+1},approvalEmailPending:true,approvalEmailNextAt:approvalAt});
    }
    const changed=await D.collection('users').updateOne({_id:user._id,id,role:user.role,email:user.email,status:user.status??null,tokenVersion:user.tokenVersion??null},{$set:userPatch,...(emailChanged||phoneChanged||privilegeChanged?{$inc:{tokenVersion:1}}:{})});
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
        if(originalProfile){const changed=await D.collection('pro_profiles').updateOne(profileIdentity(originalProfile),{$set:patch});if(!changed.matchedCount)return json({error:'Profile changed; reload account before retrying'},409);}
      }
    } else if (user.role === 'client') {
      if (profilePatch.inspirationImages !== undefined && !Array.isArray(profilePatch.inspirationImages)) {
        profilePatch.inspirationImages = [];
      }
      if (hasProfileKeys) {
        if(originalProfile){const changed=await D.collection('client_profiles').updateOne(profileIdentity(originalProfile),{$set:profilePatch});if(!changed.matchedCount)return json({error:'Profile changed; reload account before retrying'},409);}
      }
    }

    if (approvalEvent) {
      const dedupeKey = `pro-approved:${user.id}:${approvalEvent.revision}`;
      try {
        await D.collection('notifications').updateOne(
          { dedupeKey },
          {
            $setOnInsert: {
              id: `pro-approved:${approvalEvent.revision}`,
              userId: user.id,
              type: 'pro_approved',
              title: 'Professional account approved',
              message: 'Your professional account has been approved and is now active.',
              link: '/pro/dashboard',
              read: false,
              dedupeKey,
              createdAt: approvalEvent.at,
            },
          },
          { upsert: true }
        );
      } catch (e) {
        if (e?.code !== 11000) throw e;
      }
    }

    if (approvalEvent || privilegeChanged || emailChanged) {
      await logAudit(D, {
        actorId: actor.id,
        actorRole: actor.role,
        action: approvalEvent ? 'pro_approved' : 'admin_user_updated',
        targetId: user.id,
        targetRole: userPatch.role ?? user.role,
        details: {
          ...(approvalEvent ? { approvalRevision: approvalEvent.revision, profileId: originalProfile.id } : {}),
          ...(userPatch.status !== undefined && userPatch.status !== user.status ? { previousStatus: user.status ?? 'active', newStatus: userPatch.status } : {}),
          ...(userPatch.role !== undefined && userPatch.role !== user.role ? { previousRole: user.role, newRole: userPatch.role } : {}),
          ...(emailChanged ? { emailChanged: true } : {}),
        },
        ip: ipFromReq(req),
      }).catch(() => {});
    }

    // Return updated state
    const updatedUser = await D.collection('users').findOne({_id:user._id,id});
    const profile=originalProfile?await D.collection(collection).findOne(profileIdentity(originalProfile)):null;
    if(!updatedUser||(originalProfile&&!profile))return json({error:'Account changed; reload'},409);

    return json({
      ok: true,
      user: stripPwd(updatedUser),
      profile: profile ? { ...stripPwd(profile), ...(user.role === 'pro' ? { homeProScore: homeProScore(profile) } : {}) } : null
    });
  } catch (err) {
    return json({ error: 'Account operation failed' }, 500);
  }
}
