import { googleLoginConfig } from '@/lib/google-login-handlers.mjs';
import { googleOAuthMockEnabled } from '@/lib/google-oidc.mjs';
import { googleSignupConfig } from '@/lib/google-signup-handlers.mjs';
import { googleLinkConfig } from '@/lib/google-link-handlers.mjs';
import { googleUnlinkConfig } from '@/lib/google-unlink.mjs';
import { db } from '@/lib/api-helpers';
import { extractToken, getSessionUser } from '@/lib/jwt';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req) {
  const enabled = (fn) => { try { return Boolean(fn()); } catch { return false; } };
  const result = {
    loginEnabled: enabled(googleLoginConfig),
    signupEnabled: enabled(googleSignupConfig),
    linkEnabled: enabled(googleLinkConfig),
    unlinkEnabled: enabled(googleUnlinkConfig),
    mockedProvider: googleOAuthMockEnabled(process.env, 'login'),
    linked: false,
  };
  if (extractToken(req)) {
    try {
      const D = await db();
      const user = await getSessionUser(req, D);
      if (user && ['client', 'pro'].includes(user.role)) {
        const link = await D.collection('google_auth_identities').findOne({
          userId: user.id, status: 'linked', revokedAt: null,
          ...(!googleOAuthMockEnabled(process.env, 'login') ? { mocked: { $ne: true } } : {}),
        }, { projection: { _id: 1 } });
        result.linked = Boolean(link);
        result.mockedIdentity = link?.mocked === true;
      }
    } catch {
      // Provider availability is independent of an optional status lookup.
    }
  }
  return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
}
