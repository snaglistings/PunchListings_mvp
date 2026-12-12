import { googleAuthorizationUrl, googleOidcConfig, exchangeGoogleCode, googleOAuthMockEnabled } from './google-oidc.mjs';
import {
  assertGoogleAuthIndexes,
} from './google-auth-schema.mjs';
import {
  consumeGoogleState, createGoogleState, oauthCookie, readOAuthCookie,
  reserveOAuthCallback, reserveOAuthStart, safeGoogleRedirect,
} from './google-oauth-state.mjs';
import { resolveLinkedGoogleAccount } from './google-linked-account.mjs';

const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
const json = (body, status = 200) => Response.json(body, { status, headers });
const deny = () => { throw new Error('GOOGLE_LOGIN_REJECTED'); };

export function googleLoginConfig(env = process.env) {
  if (googleOAuthMockEnabled(env, 'login')) return googleOidcConfig(env, 'login');
  if (env.GOOGLE_OAUTH_LOGIN_APPROVED !== 'true' ||
      env.GOOGLE_OAUTH_STORAGE_QUALIFIED !== 'true') return null;
  return googleOidcConfig(env, 'login');
}

function completePath(role, redirect) {
  const query = new URLSearchParams({ role, next: redirect });
  return `/auth/google/complete?${query.toString()}`;
}

export function createGoogleLoginHandlers({
  getDb, getSessionUser, issueCookies, env = process.env, exchange = exchangeGoogleCode,
}) {
  async function start(req) {
    try {
      const config = googleLoginConfig(env);
      if (!config) return json({ error: 'Google sign-in unavailable' }, 503);
      if (req.headers.get('origin') !== config.origin ||
          !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')) {
        return json({ error: 'Google sign-in rejected' }, 403);
      }
      const body = await (await import('./google-oauth-state.mjs')).readOAuthJson(req);
      if (!['client', 'pro'].includes(body?.role) ||
          Object.keys(body).some((key) => !['role', 'redirect'].includes(key))) {
        return json({ error: 'Google sign-in rejected' }, 400);
      }
      const D = await getDb();
      await assertGoogleAuthIndexes(D);
      if (await getSessionUser(req, D)) return json({ error: 'Sign out before switching accounts' }, 409);
      if (!await reserveOAuthStart(D)) return json({ error: 'Too many sign-in attempts' }, 429);
      const challenge = await createGoogleState(D, {
        purpose: 'login',
        role: body.role,
        redirect: body.redirect,
      });
      const response = json({
        authorizationUrl: googleAuthorizationUrl(config, challenge, 'login'),
        mode: config.mode,
      });
      response.headers.append('Set-Cookie', oauthCookie(challenge.browserBinding));
      return response;
    } catch {
      return json({ error: 'Google sign-in unavailable' }, 503);
    }
  }

  async function callback(req) {
    let config;
    try { config = googleLoginConfig(env); } catch {}
    if (!config) return json({ error: 'Google sign-in unavailable' }, 503);
    const redirect = (path, cookies = []) => {
      const response = new Response(null, {
        status: 303,
        headers: { ...headers, Location: config.origin + path },
      });
      response.headers.append('Set-Cookie', oauthCookie());
      for (const cookie of cookies) response.headers.append('Set-Cookie', cookie);
      return response;
    };
    try {
      const url = new URL(req.url);
      const params = url.searchParams;
      if (url.origin !== config.origin || url.pathname !== '/api/auth/google/callback' ||
          params.getAll('state').length !== 1 || params.getAll('code').length !== 1 ||
          params.has('error')) deny();
      const browserBinding = readOAuthCookie(req);
      if (!browserBinding) deny();
      const D = await getDb();
      await assertGoogleAuthIndexes(D);
      if (await getSessionUser(req, D)) deny();
      const state = await consumeGoogleState(D, {
        state: params.get('state'), browserBinding, purpose: 'login',
      });
      if (!await reserveOAuthCallback(D)) deny();
      const identity = await exchange({
        code: params.get('code'), verifier: state.verifier,
        nonce: state.nonce, purpose: 'login', env,
      });
      const user = await resolveLinkedGoogleAccount(D, identity, state.role, {
        allowMock: config.mode === 'mock',
      });
      const cookies = await issueCookies(user);
      if (!Array.isArray(cookies) || cookies.length !== 2 ||
          cookies.some((cookie) => typeof cookie !== 'string' || !cookie.includes('HttpOnly'))) deny();
      const next = safeGoogleRedirect(
        state.redirect,
        state.role === 'pro' ? '/pro/dashboard' : '/client/dashboard',
      );
      return redirect(completePath(state.role, next), cookies);
    } catch {
      return redirect('/login?google=unavailable');
    }
  }
  return { start, callback };
}
