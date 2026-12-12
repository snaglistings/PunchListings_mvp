import { db } from '@/lib/api-helpers';
import { uniqueIdentity } from '@/lib/document-workflow.mjs';
import { clearAuthCookies, extractToken, verifyToken } from '@/lib/jwt';
import { validSessionRecord, validSessionVersion } from '@/lib/session-record-binding.mjs';
import { NextResponse } from 'next/server';

function extractRefreshToken(req) {
  const cookieHeader = req?.headers?.get?.('cookie') || '';
  const match = cookieHeader.match(/(?:^|;\s*)pl_refresh_token=([^;]+)/);
  if (match) {
    try { return decodeURIComponent(match[1]); } catch { return null; }
  }
  return null;
}

export async function POST(req) {
  let revoked = false;
  try {
    let token = req ? extractToken(req) : null;
    let payload = token ? verifyToken(token) : null;
    if (!payload || !['access', 'refresh'].includes(payload.type)) {
      let refreshToken = req ? extractRefreshToken(req) : null;
      if (!refreshToken && req && typeof req.json === 'function') {
        try {
          const body = await req.json();
          if (typeof body?.refreshToken === 'string') refreshToken = body.refreshToken;
        } catch {}
      }
      payload = refreshToken ? verifyToken(refreshToken) : null;
    }
    if (payload && ['access', 'refresh'].includes(payload.type) && typeof payload.sub === 'string' && payload.sub.trim()) {
      const D = await db();
      const user = await uniqueIdentity(D, 'users', 'id', payload.sub);
      const currentVersion = user?.tokenVersion ?? 0;
      const claimedVersion = payload.tv ?? 0;
      if (user && validSessionVersion(payload, user) && validSessionRecord(payload, user) &&
          Number.isSafeInteger(currentVersion) && currentVersion >= 0 && currentVersion === claimedVersion) {
        const res = await D.collection('users').updateOne(
          { _id: user._id, id: user.id, tokenVersion: user.tokenVersion ?? null },
          { $inc: { tokenVersion: 1 }, $set: { lastLogoutAt: new Date() } }
        );
        revoked = res.matchedCount === 1;
      }
    }
  } catch {
    // Always clear cookies even if session lookup is unavailable.
  }
  const res = NextResponse.json({ ok: true, revoked });
  clearAuthCookies().forEach((c) => res.headers.append('Set-Cookie', c));
  return res;
}
