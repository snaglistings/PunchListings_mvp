import { sendTransactional } from '@/lib/transactional-email';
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
    const body = await req.json();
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

    const credentialsOk = !!user && passwordOk;
    // Allow subAdmin and moderator users to login via the admin login page
    const ADMIN_ROLES = ['admin', 'subAdmin', 'moderator'];
    const roleOk = !role || (user && (user.role === role || (role === 'admin' && ADMIN_ROLES.includes(user.role))));

    if (!credentialsOk || !roleOk) {
      const rec = await recordFailedAttempt(D, identifier);
      // Notify the account holder on lockout trigger
      if (rec.locked && user?.email) {
        if (process.env.TRANSACTIONAL_EMAIL_ENABLED === 'true') {
          await sendTransactional({name:'security-alert',eventId:'lockout:'+user.id+':'+Math.floor(Date.now()/900000),to:user.email,firstName:user.firstName,path:'/forgot-password'}).catch(()=>{});
        } else await sendEmail({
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
    if (user.role === 'client') profile = await D.collection('client_profiles').findOne({ userId: user.id });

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
