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
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || typeof newPassword !== 'string' || newPassword.length < 8 || Buffer.byteLength(newPassword,'utf8') > 72) {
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
    if (!(new Date(record.expiresAt).getTime() > Date.now())) {
      return NextResponse.json({ error: 'Reset link has expired. Request a new one.' }, { status: 400 });
    }

    const user = await D.collection('users').findOne({ id: record.userId });
    if (!user) {
      return NextResponse.json({ error: 'User not found.' }, { status: 400 });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);

    // Atomically consume the token before mutating credentials. A failed write
    // requires a fresh link rather than making a consumed credential reusable.
    const claimed = await D.collection('password_reset_tokens').updateOne(
      { tokenHash, used: false, expiresAt: { $gt: new Date() } },
      { $set: { used: true, usedAt: new Date() } }
    );
    if (!claimed.matchedCount) return NextResponse.json({error:'Invalid or expired reset link.'},{status:400});

    const changed = await D.collection('users').updateOne(
      { id: user.id, tokenVersion: user.tokenVersion ?? null, password: user.password },
      { $set: { password: passwordHash, passwordChangedAt: new Date() }, $inc: { tokenVersion: 1 } }
    );

    if (!changed.matchedCount) return NextResponse.json({error:'Account changed. Request a new reset link.'},{status:409});

    // Invalidate any other unused reset tokens for the same user
    await D.collection('password_reset_tokens').updateMany(
      { userId: user.id, used: false, tokenHash: { $ne: tokenHash } },
      { $set: { used: true, usedAt: new Date(), invalidatedBy: 'reset' } }
    );

    // Clear any failed-login attempt records for this user (best-effort)
    const ip = clientIp(req);
    await clearFailedAttempts(D, attemptIdentifier(user.email, ip)).catch(() => {});

    // Confirmation email
    await sendEmail({
      to: user.email,
      subject: 'Punchlistings: your password was changed',
      body: `Hi,\n\nYour Punchlistings password was just changed. If this wasn't you, please contact support immediately.\n\n– Punchlistings Security`,
    }).catch(() => {});

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: 'Password reset could not be completed. Request a new link.' }, { status: 500 });
  }
}
