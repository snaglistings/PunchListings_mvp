import { createHash } from 'node:crypto';
import {
  createGoogleMockCode, googleOAuthMockEnabled, googleOidcConfig,
  googleRequestMatchesOrigin,
} from './google-oidc.mjs';
import { assertGoogleAuthIndexes } from './google-auth-schema.mjs';
import { readOAuthCookie } from './google-oauth-state.mjs';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const reject = () => { throw new Error('GOOGLE_MOCK_REJECTED'); };
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
const sameId = (left, right) => left != null && right != null &&
  (left === right || (typeof left.equals === 'function' && left.equals(right)));

function callbackPath(purpose) {
  return purpose === 'signup'
    ? '/api/auth/google/signup/callback'
    : purpose === 'link'
      ? '/api/auth/google/link/callback'
      : '/api/auth/google/callback';
}

async function unique(D, collection, query) {
  const rows = await D.collection(collection).find(query).limit(2).toArray();
  return rows.length === 1 ? rows[0] : null;
}

export function createGoogleMockAuthorizationHandler({ getDb, env = process.env } = {}) {
  return async function GET(req) {
    let stage = 'request';
    try {
      const url = new URL(req.url);
      stage = 'parameters';
      const purposeValues = url.searchParams.getAll('purpose');
      const stateValues = url.searchParams.getAll('state');
      const purpose = purposeValues[0];
      if (purposeValues.length !== 1 || stateValues.length !== 1 ||
          !['login', 'signup', 'link'].includes(purpose) ||
          !googleOAuthMockEnabled(env, purpose)) reject();
      const config = googleOidcConfig(env, purpose);
      stage = 'origin';
      const stateValue = stateValues[0];
      if (!googleRequestMatchesOrigin(req, config.origin) ||
          url.pathname !== '/api/auth/google/mock/authorize') reject();
      stage = 'browser binding';
      const browserBinding = readOAuthCookie(req);
      if (!browserBinding) reject();
      stage = 'database';
      const D = await getDb();
      await assertGoogleAuthIndexes(D);
      stage = 'state';
      const state = await D.collection('google_oauth_states').findOne({
        _id: hash(stateValue),
        purpose,
        browserHash: hash(browserBinding),
        expiresAt: { $gt: new Date() },
      });
      if (!state || !['client', 'pro'].includes(state.role)) reject();

      let email;
      stage = 'account selection';
      if (purpose === 'signup') {
        if (state.input?.role !== state.role) reject();
        email = `google-mock-${hash(stateValue).slice(0, 20)}@example.invalid`;
      } else if (purpose === 'link') {
        if (state.role !== 'pro' && state.role !== 'client') reject();
        email = state.email;
      } else {
        const identities = await D.collection('google_auth_identities').find({
          status: 'linked', mocked: true, mode: 'mock',
        }).limit(100).toArray();
        const candidates = [];
        for (const identity of identities) {
          const user = await unique(D, 'users', {
            id: identity.userId,
            role: state.role,
            status: 'active',
          });
          if (user && user._id != null && sameId(user._id, identity.userRecordId) &&
              user.email && Number.isSafeInteger(user.tokenVersion ?? 0) &&
              (user.tokenVersion ?? 0) >= 0) {
            candidates.push(user);
          }
        }
        if (candidates.length !== 1) {
          const target = new URL(config.redirectUri);
          target.searchParams.set('state', stateValue);
          target.searchParams.set('error', 'access_denied');
          return new Response(null, {
            status: 303,
            headers: { ...headers, Location: target.href },
          });
        }
        email = candidates[0].email;
      }
      stage = 'synthetic identity';
      if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) reject();
      const subject = `mock-${hash(email.toLowerCase()).slice(0, 48)}`;
      const code = createGoogleMockCode({ purpose, email, subject }, env);
      const target = new URL(config.redirectUri);
      target.searchParams.set('state', stateValue);
      target.searchParams.set('code', code);
      return new Response(null, {
        status: 303,
        headers: { ...headers, Location: target.href },
      });
    } catch (error) {
      const reason = error?.code || error?.message;
      console.error(
        `[google-mock] ${stage} failed:`,
        typeof reason === 'string' && /^[A-Z0-9_]{1,80}$/.test(reason) ? reason : 'internal',
      );
      return Response.json({ error: 'GOOGLE_MOCK_UNAVAILABLE' }, {
        status: 503, headers,
      });
    }
  };
}
