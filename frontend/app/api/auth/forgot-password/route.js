import { allowAuthEmail } from '@/lib/auth-email-rate.mjs';
import { db } from '@/lib/api-helpers';
import { NextResponse } from 'next/server';
import { sendEmail } from '@/lib/email';
import { sendTransactional } from '@/lib/transactional-email';
import {
  generateResetToken, hashToken, ensureAuthIndexes, RESET_TOKEN_TTL_MS,
} from '@/lib/auth-security';

// POST /api/auth/forgot-password { email }
// Always returns 200 to prevent user-enumeration.
export async function POST(req) {
  try {
    const body = await req.json();
    const normalizedEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const D = await db();
    await ensureAuthIndexes(D);

    if (!normalizedEmail || normalizedEmail.length > 254 || !await allowAuthEmail(D,'reset',normalizedEmail)) {
      return NextResponse.json({ ok: true });
    }

    const user = await D.collection('users').findOne({ email: normalizedEmail });
    if (user) {
      const origin = new URL(process.env.APP_ORIGIN);
      if (origin.protocol !== 'https:' || origin.username || origin.password) return NextResponse.json({ok:true});
      const token = generateResetToken();
      const tokenHash = hashToken(token);
      const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

      await D.collection('password_reset_tokens').insertOne({
        tokenHash,
        userId: user.id,
        tokenVersion: user.tokenVersion ?? 0,
        used: false,
        expiresAt,
        createdAt: new Date(),
      });

      const path = '/reset-password?token=' + encodeURIComponent(token);
      const link = new URL(path,origin).href;
      if (process.env.TRANSACTIONAL_EMAIL_ENABLED === 'true') {
        await sendTransactional({name:'password-reset',eventId:tokenHash,to:user.email,firstName:user.firstName,path}).catch(() => console.warn('[email] reset event failed'));
        return NextResponse.json({ok:true});
      }
      await sendEmail({
        to: user.email,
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
