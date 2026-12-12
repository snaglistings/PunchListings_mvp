import { db } from '@/lib/api-helpers';
import {uniqueIdentity} from '@/lib/document-workflow.mjs';
import { verifyToken, signAccessToken, signRefreshToken, buildAuthCookies } from '@/lib/jwt';
import { validSessionRecord, validSessionVersion } from '@/lib/session-record-binding.mjs';
import { NextResponse } from 'next/server';

const json = (body, status = 200) => NextResponse.json(body, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});

export async function POST(req) {
  try {
    const cookieHeader = req.headers.get('cookie') || '';
    const match = cookieHeader.match(/(?:^|;\s*)pl_refresh_token=([^;]+)/);
    let token = match ? decodeURIComponent(match[1]) : null;
    if (!token) {
      try {
        const body = await req.json();
        token = body?.refreshToken;
      } catch (_) {}
    }
    if (!token) return json({ error: 'no refresh token' }, 401);
    const payload = verifyToken(token);
    if (!payload || payload.type !== 'refresh') return json({ error: 'invalid refresh token' }, 401);
    const D = await db();
    const user = await uniqueIdentity(D,'users','id',payload.sub);
    if (!user || (user.status != null && user.status !== 'active')) return json({ error: 'session unavailable' }, 401);
    if (!validSessionVersion(payload, user) || !validSessionRecord(payload, user)) return json({ error: 'session expired' }, 401);
    const bindRecord = Object.hasOwn(payload, 'record');
    const accessToken = signAccessToken(user, { bindRecord });
    const res = json({ token: accessToken });
    const refreshToken = bindRecord ? signRefreshToken(user, { bindRecord: true }) : token;
    const cookies = buildAuthCookies(accessToken, refreshToken);
    cookies.forEach((c) => res.headers.append('Set-Cookie', c));
    return res;
  } catch (err) {
    return json({ error: 'Session refresh unavailable' }, 500);
  }
}
