import {issueVerification} from '@/lib/email-verification';
import { sendTransactional } from '@/lib/transactional-email';
import { db, stripPwd } from '@/lib/api-helpers';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { ZIPS, ATLANTA_CENTER } from '@/lib/zips';
import { signAccessToken, signRefreshToken, buildAuthCookies } from '@/lib/jwt';
import { NextResponse } from 'next/server';

export async function POST(req) {
  try {
    const body = await req.json();
    const { name, email, password, zip, businessName,
            firstName, lastName, phone } = body || {};
    // Only allow user-facing roles; never accept admin/subAdmin/moderator from the request body
    const ALLOWED_SIGNUP_ROLES = new Set(['pro', 'client']);
    const requestedRole = (body?.role || '').toLowerCase();
    const role = ALLOWED_SIGNUP_ROLES.has(requestedRole) ? requestedRole : 'client';
    if (!email || !password) return NextResponse.json({ error: 'email and password required' }, { status: 400 });
    if (password.length < 6) return NextResponse.json({ error: 'password must be at least 6 characters' }, { status: 400 });
    const D = await db();
    const exists = await D.collection('users').findOne({ email: email.toLowerCase() });
    if (exists) return NextResponse.json({ error: 'email already registered' }, { status: 409 });

    // Resolve display name: prefer firstName+lastName, fall back to name or email
    const displayName = (firstName && lastName)
      ? `${firstName} ${lastName}`
      : (firstName || lastName || name || email);

    const id = uuidv4();
    const { acceptedTos, acceptedPrivacy } = body;
    const now = new Date();
    const user = {
      id, name: displayName, email: email.toLowerCase(),
      password: bcrypt.hashSync(password, 10), role,
      ...(firstName ? { firstName } : {}),
      ...(lastName  ? { lastName  } : {}),
      ...(phone     ? { phone     } : {}),
      isModerator: false, emailVerified: false,
      acceptedTos:        acceptedTos        ? { at: now, version: '2026-01-01' } : null,
      acceptedPrivacy:    acceptedPrivacy    ? { at: now, version: '2026-01-01' } : null,
      acceptedGuidelines: null,
      createdAt: now
    };
    await D.collection('users').insertOne(user);
    let profile = null;
    if (role === 'pro') {
      const z = ZIPS[zip] || ATLANTA_CENTER;
      profile = {
        id: uuidv4(), userId: id,
        businessName: businessName || displayName,
        ownerName: displayName,
        firstName: firstName || '', lastName: lastName || '',
        phone: phone || '', email: email.toLowerCase(),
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
      await D.collection('pro_profiles').insertOne(profile);

      // Apply referral code (best-effort — never block signup on failure)
      const refCode = (body.referralCode || '').trim().toUpperCase();
      if (refCode) {
        try {
          const referrer = await D.collection('pro_profiles').findOne({ referralCode: refCode });
          if (referrer && referrer.id !== profile.id) {
            const REFERRER_BONUS = 10;
            const REFEREE_BONUS  = 20;
            await D.collection('pro_profiles').updateOne({ id: referrer.id }, { $inc: { credits: REFERRER_BONUS } });
            await D.collection('pro_profiles').updateOne(
              { id: profile.id },
              { $inc: { credits: REFEREE_BONUS }, $set: { referredBy: referrer.id, referredAt: new Date() } }
            );
            const now = new Date();
            await D.collection('credits_transactions').insertMany([
              { id: uuidv4(), proId: referrer.id, amount: REFERRER_BONUS, type: 'referral_bonus', cost: 0, status: 'paid',
                meta: { referredProId: profile.id, referredName: profile.businessName || displayName }, createdAt: now },
              { id: uuidv4(), proId: profile.id, amount: REFEREE_BONUS, type: 'referral_bonus', cost: 0, status: 'paid',
                meta: { referrerProId: referrer.id, referrerName: referrer.businessName || referrer.ownerName || '' }, createdAt: now },
            ]);
            await D.collection('notifications').insertOne({
              id: uuidv4(), userId: referrer.userId, type: 'referral',
              title: `+${REFERRER_BONUS} credits — new referral`,
              body: `${profile.businessName || displayName} joined Punchlistings with your code.`,
              link: '/pro/dashboard?tab=profile', read: false, createdAt: now,
            });
            // Reflect bonus on the profile we return to the client
            profile.credits = (profile.credits || 0) + REFEREE_BONUS;
            profile.referredBy = referrer.id;
          }
        } catch (_) { /* swallow — referral is non-critical */ }
      }
    } else if (role === 'client') {
      profile = {
        id: uuidv4(), userId: id,
        firstName: firstName || '', lastName: lastName || '',
        street: body.street || '', address2: body.address2 || '',
        city: body.city || '', state: body.state || '', zipcode: zip || '',
        phone: phone || '', email: email.toLowerCase(),
        inspirationImages: [],
        favorites: [], moodboard: []
      };
      await D.collection('client_profiles').insertOne(profile);
    }

    await sendTransactional({name:role === 'pro' ? 'welcome-pro' : 'welcome-homeowner',eventId:id,to:user.email,firstName:firstName || displayName,path:role === 'pro' ? '/pro/dashboard' : '/'}).catch(() => console.warn('[email] welcome event failed'));
    await issueVerification(D,user).catch(()=>console.warn('[email] verification request failed'));
    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    const cleanUser = stripPwd(user);
    const cleanProfile = stripPwd(profile);

    const res = NextResponse.json({ user: cleanUser, profile: cleanProfile, token: accessToken, refreshToken });
    const cookies = buildAuthCookies(accessToken, refreshToken);
    cookies.forEach((c) => res.headers.append('Set-Cookie', c));
    return res;
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
