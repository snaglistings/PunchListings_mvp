import {passwordResetOrigin} from '@/lib/password-reset-origin.mjs';
import { db } from '@/lib/api-helpers';
import { NextResponse } from 'next/server';
import { sendEmail } from '@/lib/email';
import {uniqueIdentity} from '@/lib/document-workflow.mjs';
import {
  generateResetToken, hashToken, ensureAuthIndexes, RESET_TOKEN_TTL_MS,
} from '@/lib/auth-security';

// POST /api/auth/forgot-password { email }
// Always returns 200 to prevent user-enumeration.
export async function POST(req) {
  try {
    const body = await req.json();
    const normalizedEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!normalizedEmail || normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return NextResponse.json({ok:true});
    const origin=passwordResetOrigin(process.env.APP_ORIGIN,process.env.NODE_ENV);
    if(!origin)return NextResponse.json({ok:true});
    const D = await db();
    await ensureAuthIndexes(D);

    if (!normalizedEmail) {
      return NextResponse.json({ ok: true });
    }

    const user = await uniqueIdentity(D,'users','email',normalizedEmail);
    const current=user&&await uniqueIdentity(D,'users','id',user.id);
    if (user&&current&&String(current._id)===String(user._id)&&current.email===user.email&&(user.status==null||user.status==='active')) {
      // Atomic per-account cooldown; concurrent requests cannot send a burst.
      const now = new Date();
      const allowed = await D.collection('users').updateOne(
        { _id:user._id,id: user.id,email:user.email,tokenVersion:user.tokenVersion??null,$or: [{ resetRequestedAt: { $exists: false } }, { resetRequestedAt: null }, { resetRequestedAt: { $lte: new Date(now.getTime()-60000) } }] },
        { $set: { resetRequestedAt: now } }
      );
      if (!allowed.matchedCount) return NextResponse.json({ok:true});
      const token = generateResetToken();
      const tokenHash = hashToken(token);
      const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

      await D.collection('password_reset_tokens').insertOne({
        tokenHash,
        userId: user.id,
        accountDocumentId:user._id,destination:user.email,tokenVersion:user.tokenVersion??0,
        used: false,
        expiresAt,
        createdAt: new Date(),
      });

      // Use only the configured trusted origin; never caller-supplied headers.
      const link = `${origin}/reset-password?token=${token}`;

      const delivery = await sendEmail({
        to: user.email,
        sensitive: true,
        subject: 'Punchlistings: reset your password',
        body: `Hi,\n\nWe received a request to reset your Punchlistings password. Click the link below to set a new one. The link expires in 1 hour and can be used only once.\n\n${link}\n\nIf you didn't request this, you can safely ignore this email.\n\n– Punchlistings`,
      }).catch(() => null);
      if (!delivery || delivery.mock || delivery.status !== 'sent' || !delivery.msgId) {
        await D.collection('password_reset_tokens').updateOne({tokenHash,used:false},{$set:{used:true,usedAt:new Date(),invalidatedBy:'delivery_failed'}});
      }
    }

    // Same response regardless of whether the email exists
    return NextResponse.json({ ok: true });
  } catch (err) {
    // Never expose error details on this route
    return NextResponse.json({ ok: true });
  }
}
