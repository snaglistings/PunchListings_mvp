import { sendTransactional } from '@/lib/transactional-email';
import { db } from '@/lib/api-helpers';
import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { hashToken, ensureAuthIndexes, clearFailedAttempts, attemptIdentifier, clientIp } from '@/lib/auth-security';
import { sendEmail } from '@/lib/email';

// POST /api/auth/reset-password { token, newPassword }
// Validates token, sets new bcrypt hash, bumps tokenVersion to invalidate sessions.
export async function POST(req) {
  try {
    const body = await req.json();
    const { token, newPassword } = body || {};
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || typeof newPassword !== 'string' || newPassword.length < 8 || Buffer.byteLength(newPassword)>72) {
      return NextResponse.json({ error: 'Token and a password of 8+ characters are required.' }, { status: 400 });
    }
    const D = await db();
    await ensureAuthIndexes(D);

    const tokenHash = hashToken(token);
    const record = await D.collection('password_reset_tokens').findOne({ tokenHash });
    if (!record) {
      return NextResponse.json({ error: 'Invalid or expired reset link.' }, { status: 400 });
    }
    if (record.used) {
      return NextResponse.json({ error: 'This reset link has already been used.' }, { status: 400 });
    }
    if (new Date(record.expiresAt).getTime() < Date.now()) {
      return NextResponse.json({ error: 'Reset link has expired. Request a new one.' }, { status: 400 });
    }

    const user = await D.collection('users').findOne({ id: record.userId });
    if (!user) {
      return NextResponse.json({ error: 'User not found.' }, { status: 400 });
    }

    const passwordHash = bcrypt.hashSync(newPassword, 10);

    const version = record.tokenVersion;
    if (!Number.isInteger(version) || version !== (user.tokenVersion ?? 0)) return NextResponse.json({error:'Invalid or expired reset link.'},{status:400});
    const changed = await D.collection('users').updateOne(
      { id: user.id, ...(version===0 ? {$or:[{tokenVersion:0},{tokenVersion:{$exists:false}}]} : {tokenVersion:version}) },
      { $set: { password: passwordHash, passwordChangedAt: new Date() }, $inc: { tokenVersion: 1 } }
    );

    if (!changed.modifiedCount) return NextResponse.json({error:'Invalid or expired reset link.'},{status:400});
    await D.collection('password_reset_tokens').updateOne(
      { tokenHash },
      { $set: { used: true, usedAt: new Date() } }
    );

    // Invalidate any other unused reset tokens for the same user
    await D.collection('password_reset_tokens').updateMany(
      { userId: user.id, used: false, tokenHash: { $ne: tokenHash } },
      { $set: { used: true, usedAt: new Date(), invalidatedBy: 'reset' } }
    );

    // Clear any failed-login attempt records for this user (best-effort)
    const ip = clientIp(req);
    await clearFailedAttempts(D, attemptIdentifier(user.email, ip)).catch(() => {});

    // Confirmation email
    if (process.env.TRANSACTIONAL_EMAIL_ENABLED === 'true') {
      await sendTransactional({name:'security-alert',eventId:'password-change:'+tokenHash,to:user.email,firstName:user.firstName,path:'/forgot-password'}).catch(()=>{});
    } else await sendEmail({
      to: user.email,
      subject: 'Punchlistings: your password was changed',
      body: `Hi,\n\nYour Punchlistings password was just changed. If this wasn't you, please contact support immediately.\n\n– Punchlistings Security`,
    }).catch(() => {});

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
