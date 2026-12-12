import { db } from '@/lib/api-helpers';
import { getSessionUser } from '@/lib/jwt';
import { createGoogleLoginHandlers } from '@/lib/google-login-handlers.mjs';
import { issueGoogleAuthCookies } from '@/lib/google-auth-session.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const handlers = createGoogleLoginHandlers({
  getDb: db, getSessionUser, issueCookies: issueGoogleAuthCookies,
});
export const GET = handlers.callback;
