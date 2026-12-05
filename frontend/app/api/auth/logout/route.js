import { clearAuthCookies } from '@/lib/jwt';
import { NextResponse } from 'next/server';

export async function POST() {
  const res = NextResponse.json({ ok: true });
  clearAuthCookies().forEach((c) => res.headers.append('Set-Cookie', c));
  return res;
}
