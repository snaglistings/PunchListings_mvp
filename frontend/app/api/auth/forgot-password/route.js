import {passwordResetOrigin} from '@/lib/password-reset-origin.mjs';
import { db } from '@/lib/api-helpers';
import { NextResponse } from 'next/server';
import { sendEmail } from '@/lib/email';
import {
  generateResetToken, hashToken, ensureAuthIndexes, RESET_TOKEN_TTL_MS,
} from '@/lib/auth-security';

// POST /api/auth/forgot-password { email }
// Always returns 200 to prevent user-enumeration.
export async function POST(req) {
  try {
    const body = await req.json();
    const normalizedEmail = ((body?.email) || '').toLowerCase();
    const origin=passwordResetOrigin(process.env.APP_ORIGIN,process.env.NODE_ENV);
    if(!origin)return NextResponse.json({ok:true});
    const D = await db();
    await ensureAuthIndexes(D);

    if (!normalizedEmail) {
      return NextResponse.json({ ok: true });
    }

    const user = await D.collection('users').findOne({ email: normalizedEmail });
    if (user) {
      const token = generateResetToken();
      const tokenHash = hashToken(token);
      const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

      await D.collection('password_reset_tokens').insertOne({
        tokenHash,
        userId: user.id,
        used: false,
        expiresAt,
        createdAt: new Date(),
      });

      // Use only the configured trusted origin; never caller-supplied headers.
      const link = `${origin}/reset-password?token=${token}`;

      await sendEmail({
        to: user.email,
        sensitive: true,
        subject: 'Punchlistings: reset your password',
        body: `Hi,\n\nWe received a request to reset your Punchlistings password. Click the link below to set a new one. The link expires in 1 hour and can be used only once.\n\n${link}\n\nIf you didn't request this, you can safely ignore this email.\n\n– Punchlistings`,
      }).catch(() => {});
    }

    // Same response regardless of whether the email exists
    return NextResponse.json({ ok: true });
  } catch (err) {
    // Never expose error details on this route
    return NextResponse.json({ ok: true });
  }
}
