import {currentPolicies,hasCurrentAcceptance} from '@/lib/legal-policies.mjs';
import {professionalVerification} from '@/lib/account-verification.mjs';
import { db, stripPwd } from '@/lib/api-helpers';
import bcrypt from 'bcryptjs';
import { signAccessToken, signRefreshToken, buildAuthCookies } from '@/lib/jwt';
import { NextResponse } from 'next/server';
import {
  clientIp, attemptIdentifier, checkLockout, recordFailedAttempt,
  clearFailedAttempts, ensureAuthIndexes, MAX_FAILED_ATTEMPTS,
} from '@/lib/auth-security';
import { sendEmail } from '@/lib/email';

// Constant-time-ish dummy hash used when email doesn't exist — prevents
// user enumeration via response timing.
const DUMMY_HASH = '$2a$10$abcdefghijklmnopqrstuv0123456789AbCdEfGhIjKlMnOpQrSt';

export async function POST(req) {
  try {
    const body = await req.json().catch(()=>null);
    if(!body||typeof body.email!=='string'||typeof body.password!=='string'||!body.email.trim()||!body.password)return NextResponse.json({error:'Email and password required'},{status:400});
    const { email, password, role } = body || {};
    const D = await db();
    await ensureAuthIndexes(D);

    const normalizedEmail = (email || '').toLowerCase();
    const ip = clientIp(req);
    const identifier = attemptIdentifier(normalizedEmail, ip);

    // Lockout check
    const lock = await checkLockout(D, identifier);
    if (lock.locked) {
      const minutes = Math.ceil(lock.retryAfterMs / 60000);
      return NextResponse.json(
        { error: `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, lockedUntilMs: Date.now() + lock.retryAfterMs },
        { status: 423 }
      );
    }

    const user = await D.collection('users').findOne({ email: normalizedEmail });

    // Always run bcrypt.compare to keep response timing stable
    const hash = user?.password || DUMMY_HASH;
    const passwordOk = bcrypt.compareSync(password || '', hash);

    const credentialsOk = !!user && passwordOk && (user.status == null || user.status === 'active');
    // Allow subAdmin and moderator users to login via the admin login page
    const ADMIN_ROLES = ['admin', 'subAdmin', 'moderator'];
    const roleOk = !role || (user && (user.role === role || (role === 'admin' && ADMIN_ROLES.includes(user.role))));

    if (!credentialsOk || !roleOk) {
      const rec = await recordFailedAttempt(D, identifier);
      // Notify the account holder on lockout trigger
      if (rec.locked && user?.email) {
        await sendEmail({
          to: user.email,
          subject: 'Punchlistings: your account is temporarily locked',
          body: `We detected ${MAX_FAILED_ATTEMPTS} failed sign-in attempts to your account from IP ${ip}. As a precaution, sign-in has been disabled for 15 minutes. If this wasn't you, please reset your password immediately at /forgot-password.\n\n– Punchlistings Security`,
        }).catch(() => {});
      }
      const remaining = Math.max(0, MAX_FAILED_ATTEMPTS - rec.failedCount);
      const message = !roleOk && credentialsOk ? `Not a ${role} account` : 'Invalid credentials';
      return NextResponse.json(
        rec.locked
          ? { error: 'Too many failed attempts. Account locked for 15 minutes.' }
          : { error: message, attemptsRemaining: remaining },
        { status: rec.locked ? 423 : 401 }
      );
    }

    // Success — clear counters
    await clearFailedAttempts(D, identifier);

    let profile = null;
    if (user.role === 'pro') profile = await D.collection('pro_profiles').findOne({ userId: user.id });
    if (user.role === 'pro' && profile) profile = professionalVerification(profile);
    if (user.role === 'client') profile = await D.collection('client_profiles').findOne({ userId: user.id });

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    const cleanUser = stripPwd(user);
    const cleanProfile = stripPwd(profile);

    const policyAcceptanceRequired=!hasCurrentAcceptance(user,await currentPolicies(D));
    const res = NextResponse.json({ user: cleanUser, profile: cleanProfile, token: accessToken, refreshToken, policyAcceptanceRequired });
    const cookies = buildAuthCookies(accessToken, refreshToken);
    cookies.forEach((c) => res.headers.append('Set-Cookie', c));
    return res;
  } catch (err) {
    console.error('[auth login] request failed',err?.name,err?.code);
    return NextResponse.json({ error: 'Authentication service unavailable. Please retry or contact support.' }, { status: ['MongoServerSelectionError','MongoNetworkError','MongoNetworkTimeoutError','MongoWaitQueueTimeoutError'].includes(err?.name)?503:500 });
  }
}
