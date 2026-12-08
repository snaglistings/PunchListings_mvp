import { db } from '@/lib/api-helpers';
import {validSessionRecord,validSessionVersion} from '@/lib/session-record-binding.mjs';
import {uniqueIdentity} from '@/lib/document-workflow.mjs';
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
    if (!payload || payload.type !== 'refresh' || typeof payload.sub!=='string'||!payload.sub.trim()) return NextResponse.json({ error: 'invalid refresh token' }, { status: 401 });
    const D = await db();
    const user = await uniqueIdentity(D,'users','id',payload.sub);
    if (!user || (user.status != null && user.status !== 'active')||!['client','pro','admin','subAdmin','moderator'].includes(user.role)) return NextResponse.json({ error: 'session unavailable' }, { status: 401 });
    if (!validSessionVersion(payload,user)||!validSessionRecord(payload,user)||(Object.hasOwn(payload,'record')&&(payload.role!==user.role||payload.email!==user.email))) return NextResponse.json({ error: 'session expired' }, { status: 401 });
    const accessToken = signAccessToken(user,{bindRecord:Object.hasOwn(payload,'record')});
    const res = NextResponse.json({ token: accessToken },{headers:{'Cache-Control':'private, no-store'}});
    const cookies = buildAuthCookies(accessToken, token);
    cookies.forEach((c) => res.headers.append('Set-Cookie', c));
    return res;
  } catch (err) {
    return NextResponse.json({ error: 'Session refresh unavailable' }, { status: 500 });
  }
}
