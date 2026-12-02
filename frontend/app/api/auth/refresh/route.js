import { db } from '@/lib/api-helpers';
import { verifyToken, signAccessToken, buildAuthCookies } from '@/lib/jwt';
import { NextResponse } from 'next/server';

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
    if (!token) return NextResponse.json({ error: 'no refresh token' }, { status: 401 });
    const payload = verifyToken(token);
    if (!payload || payload.type !== 'refresh') return NextResponse.json({ error: 'invalid refresh token' }, { status: 401 });
    const D = await db();
    const user = await D.collection('users').findOne({ id: payload.sub });
    if (!user) return NextResponse.json({ error: 'user not found' }, { status: 401 });
    if ((payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
      return NextResponse.json({ error: "refresh token revoked" }, { status: 401 });
    }
    const accessToken = signAccessToken(user);
    const res = NextResponse.json({ token: accessToken });
    const cookies = buildAuthCookies(accessToken, token);
    cookies.forEach((c) => res.headers.append('Set-Cookie', c));
    return res;
  } catch (err) {
    return NextResponse.json({ error: "refresh failed" }, { status: 500 });
  }
}
