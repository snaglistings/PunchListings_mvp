/**
 * Catch-all API fallback.
 *
 * All real API routes live in modular files under /app/api/<route>/route.js
 * (auth, pros, leads, quotes, invoices, schedule, chat, forum, notifications,
 *  credits, analytics, disputes, stats, services, settings, zips, …).
 *
 * This file used to be a 566-line monolithic router that has since been broken
 * out. We keep it only to return a clean 404 for any /api/* path that doesn't
 * match a modular route — instead of returning a confusing HTML page.
 */
import { NextResponse } from 'next/server';

async function notFound(request, ctx) {
  const params = await ctx.params;
  const segs = params?.path || [];
  return NextResponse.json(
    { error: 'not found', route: '/' + segs.join('/'), method: request.method },
    { status: 404 },
  );
}

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const DELETE = notFound;
export const PATCH = notFound;
