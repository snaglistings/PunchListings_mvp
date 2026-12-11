import {redeemReferral} from '@/lib/referral-ledger.mjs';
import {currentPolicies,acceptancePatch,archivePolicies} from '@/lib/legal-policies.mjs';
import { db, stripPwd } from '@/lib/api-helpers';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { ZIPS, ATLANTA_CENTER } from '@/lib/zips';
import { signAccessToken, signRefreshToken, buildAuthCookies } from '@/lib/jwt';
import { NextResponse } from 'next/server';

async function saveSignupCleanup(D, cleanup) {
  try {
    await D.collection('signup_cleanup').updateOne(
      { id: cleanup.id },
      { $set: cleanup },
      { upsert: true }
    );
    return true;
  } catch {
    console.error('[signup] failed to record incomplete account cleanup', {
      userId: cleanup.userId,
    });
    return false;
  }
}

async function removeFailedSignup(D, userId, profileCollection, creditTransactionId, email) {
  const cleanup = {
    id: `signup-cleanup:${userId}`,
    userId,
    email,
    profileCollection,
    creditTransactionId: creditTransactionId || null,
    status: 'pending',
    pending: { profile: true, creditTransaction: Boolean(creditTransactionId), user: true },
    failures: [],
    updatedAt: new Date(),
  };
  await saveSignupCleanup(D, cleanup);

  const failures = [];
  try {
    await D.collection(profileCollection).deleteMany({ userId });
    cleanup.pending.profile = false;
  } catch {
    failures.push('profile');
  }
  if (creditTransactionId) {
    try {
      await D.collection('credits_transactions').deleteOne({ id: creditTransactionId });
      cleanup.pending.creditTransaction = false;
    } catch {
      failures.push('creditTransaction');
    }
  }
  if (!cleanup.pending.profile && !cleanup.pending.creditTransaction) {
    try {
      await D.collection('users').deleteOne({ id: userId });
      cleanup.pending.user = false;
    } catch {
      failures.push('user');
    }
  }

  cleanup.failures = failures;
  cleanup.updatedAt = new Date();
  if (Object.values(cleanup.pending).every((pending) => !pending)) {
    try {
      await D.collection('signup_cleanup').deleteOne({ id: cleanup.id });
      return;
    } catch {
      // Keep the journal so a later signup attempt can safely repeat the deletes.
      failures.push('journal');
      cleanup.failures = failures;
    }
  }
  await saveSignupCleanup(D, cleanup);
  console.error('[signup] failed to remove incomplete account', {
    userId,
    failures: failures.length,
  });
}

async function recoverFailedSignup(D, user) {
  try {
    const cleanup = await D.collection('signup_cleanup').findOne({
      userId: user.id,
      status: 'pending',
    });
    if (!cleanup) return false;
    if (!['client_profiles', 'pro_profiles'].includes(cleanup.profileCollection)) {
      console.error('[signup] invalid incomplete account cleanup record', { userId: user.id });
      return false;
    }
    await removeFailedSignup(
      D,
      user.id,
      cleanup.profileCollection,
      cleanup.creditTransactionId || null,
      cleanup.email
    );
    return !(await D.collection('signup_cleanup').findOne({
      userId: user.id,
      status: 'pending',
    }));
  } catch {
    // A recovery attempt must not turn a duplicate signup into a different error.
    console.error('[signup] could not retry incomplete account cleanup', { userId: user.id });
    return false;
  }
}

async function activateWelcomeEmail(D, user) {
  await D.collection('users').updateOne(
    { id: user.id },
    { $set: { welcomeEmailPending: true } }
  );
  user.welcomeEmailPending = true;
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { name, email, password, zip, businessName,
            firstName, lastName, phone } = body || {};
    // Only allow user-facing roles; never accept admin/subAdmin/moderator from the request body
    const ALLOWED_SIGNUP_ROLES = new Set(['pro', 'client']);
    const requestedRole = (body?.role || '').toLowerCase();
    const role = ALLOWED_SIGNUP_ROLES.has(requestedRole) ? requestedRole : 'client';
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!normalizedEmail || normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return NextResponse.json({ error: 'Valid email and password required' }, { status: 400 });
    }
    if (typeof password !== 'string' || password.length < 6 || Buffer.byteLength(password, 'utf8') > 72) {
      return NextResponse.json({ error: 'password must be between 6 and 72 bytes' }, { status: 400 });
    }
    const D = await db();
    const policies=await currentPolicies(D);
    const acceptance=acceptancePatch(body.agreements,policies);
    if(!acceptance)return NextResponse.json({error:'Review and accept all three current policies before signing up',code:'POLICY_ACCEPTANCE_REQUIRED'},{status:409});
    await archivePolicies(D,policies);
    let exists = await D.collection('users').findOne({ email: normalizedEmail });
    if (exists && await recoverFailedSignup(D, exists)) {
      exists = await D.collection('users').findOne({ email: normalizedEmail });
    }
    if (exists) return NextResponse.json({ error: 'email already registered' }, { status: 409 });

    // Resolve display name: prefer firstName+lastName, fall back to name or email
    const displayName = (firstName && lastName)
      ? `${firstName} ${lastName}`
      : (firstName || lastName || name || normalizedEmail);

    const id = uuidv4();
    const now = new Date();
    const user = {
      id, name: displayName, email: normalizedEmail,
      password: bcrypt.hashSync(password, 10), role,
      ...(firstName ? { firstName } : {}),
      ...(lastName  ? { lastName  } : {}),
      ...(phone     ? { phone     } : {}),
      verifiedEmail:false,verifiedPhone:false,
      isModerator: false,
      ...acceptance,
      policyAcceptanceHistory:policies.map(p=>({slug:p.slug,version:p.version,at:now})),
      createdAt: now,
      welcomeEmailIntent:{version:1,revision:id,at:now,role,destination:normalizedEmail},
      welcomeEmailPending:false
    };
    try {
      await D.collection('users').insertOne(user);
    } catch (err) {
      // The isolated/managed email index is the final guard against concurrent
      // requests that both pass the availability check above.
      if (err?.code === 11000) {
        return NextResponse.json({ error: 'email already registered' }, { status: 409 });
      }
      throw err;
    }
    let profile = null;
    if (role === 'pro') {
      const z = ZIPS[zip] || ATLANTA_CENTER;
      profile = {
        id: uuidv4(), userId: id,
        businessName: businessName || displayName,
        ownerName: displayName,
        firstName: firstName || '', lastName: lastName || '',
        phone: phone || '', email: normalizedEmail,
        street: body.street || '', city: body.city || '', state: body.state || '', zipcode: zip || '',
        businessStreet: body.businessStreet || '', businessCity: body.businessCity || '',
        businessState: body.businessState || '', businessZipcode: body.businessZipcode || zip || '',
        businessPhone: body.businessPhone || '', businessEmail: body.businessEmail || '',
        profileImage: body.profileImage || '',
        businessImage: body.businessImage || '',
        sameAsHomeAddress: body.sameAsHomeAddress ?? false,
        avatarUrl: `https://i.pravatar.cc/200?u=${id}`,
        bio: 'Welcome to Punchlistings!',
        services: [], serviceIds: [], zip: zip || '30303',
        lat: (z.lat || ATLANTA_CENTER.lat) + (Math.random() - 0.5) * 0.01,
        lng: (z.lng || ATLANTA_CENTER.lng) + (Math.random() - 0.5) * 0.01,
        hourlyRate: 75, rating: 0, reviewsCount: 0, hireCount: 0, badges: ['Rising Star'],
        portfolio: [], verifiedPhone: false, verifiedEmail: false, responseHours: 24, completeness: 40,
        credits: 20,
        proInsurances: [], proLicenses: [], proCertificates: [],
        createdAt: new Date()
      };
      const creditTransactionId = `welcome-bonus:${profile.id}`;
      try {
        await D.collection('pro_profiles').insertOne(profile);
        await D.collection('credits_transactions').updateOne(
          { id: creditTransactionId },
          {
            $setOnInsert: {
              id: creditTransactionId,
              proId: profile.id,
              userId: id,
              type: 'welcome_bonus',
              amount: 20,
              balanceAfter: 20,
              description: 'Welcome bonus credits',
              createdAt: now,
            },
          },
          { upsert: true }
        );
      } catch (e) {
        if (e?.code !== 11000) {
          await removeFailedSignup(D, id, 'pro_profiles', creditTransactionId, normalizedEmail);
          throw e;
        }
      }
      try {
        await activateWelcomeEmail(D, user);
      } catch (err) {
        await removeFailedSignup(D, id, 'pro_profiles', creditTransactionId, normalizedEmail);
        throw err;
      }

      // Shared durable redemption; signup is not rolled back if referral is pending.
      if(typeof body.referralCode==='string'&&body.referralCode.trim()){
        try{await redeemReferral(D,user,profile.id,body.referralCode);}
        catch(e){console.warn('[referral] signup redemption pending or rejected',e.status||503);}
        profile=await D.collection('pro_profiles').findOne({id:profile.id,userId:id});
      }
    } else if (role === 'client') {
      profile = {
        id: uuidv4(), userId: id,
        firstName: firstName || '', lastName: lastName || '',
        street: body.street || '', address2: body.address2 || '',
        city: body.city || '', state: body.state || '', zipcode: zip || '',
        phone: phone || '', email: normalizedEmail,
        inspirationImages: [],
        favorites: [], moodboard: []
      };
      try {
        await D.collection('client_profiles').insertOne(profile);
        await activateWelcomeEmail(D, user);
      } catch (err) {
        await removeFailedSignup(D, id, 'client_profiles', null, normalizedEmail);
        throw err;
      }
    }

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    const cleanUser = stripPwd(user);
    const cleanProfile = stripPwd(profile);

    const res = NextResponse.json({ user: cleanUser, profile: cleanProfile, token: accessToken, refreshToken });
    const cookies = buildAuthCookies(accessToken, refreshToken);
    cookies.forEach((c) => res.headers.append('Set-Cookie', c));
    return res;
  } catch (err) {
    return NextResponse.json({ error: 'Registration failed' }, { status: 500 });
  }
}
