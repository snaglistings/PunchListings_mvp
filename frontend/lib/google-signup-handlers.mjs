import { createHash, randomBytes } from 'node:crypto';
import {
  createOidcChallenge, exchangeGoogleCode, googleAuthorizationUrl, googleOidcConfig,
  googleOAuthMockEnabled, googleRequestMatchesOrigin,
} from './google-oidc.mjs';
import { assertGoogleAuthIndexes } from './google-auth-schema.mjs';
import {
  consumeGoogleState, createGoogleState, oauthCookie, readOAuthCookie,
  readOAuthJson, reserveOAuthCallback, reserveOAuthStart, safeGoogleRedirect,
} from './google-oauth-state.mjs';
import {
  assertGoogleRegistrationIndexes, googleRegistrationInput, recoverGoogleRegistrationReferral,
  registerGoogleAccount, registrationPolicies,
} from './google-registration.mjs';
import { acceptancePatch } from './legal-policies.mjs';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const deny = () => { throw new Error('GOOGLE_SIGNUP_REJECTED'); };
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
const json = (body, status = 200) => Response.json(body, { status, headers });

export function googleSignupConfig(env = process.env) {
  if (googleOAuthMockEnabled(env, 'signup')) return googleOidcConfig(env, 'signup');
  if (env.GOOGLE_OAUTH_SIGNUP_APPROVED !== 'true' ||
      env.GOOGLE_OAUTH_LOGIN_APPROVED !== 'true' ||
      env.GOOGLE_OAUTH_STORAGE_QUALIFIED !== 'true' ||
      env.GOOGLE_OAUTH_REGISTRATION_QUALIFIED !== 'true') return null;
  return googleOidcConfig(env, 'signup');
}

const completePath = (role, redirect) => {
  const query = new URLSearchParams({ role, next: redirect });
  return `/auth/google/complete?${query.toString()}`;
};

export function createGoogleSignupHandlers({
  getDb, getSessionUser, hashPassword, transaction, locationForZip, redeemReferral,
  issueCookies, env = process.env, exchange = exchangeGoogleCode,
}) {
  async function start(req) {
    try {
      const config = googleSignupConfig(env);
      if (!config) return json({ error: 'Google signup unavailable' }, 503);
      if (req.headers.get('origin') !== config.origin ||
          !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')) {
        return json({ error: 'Google signup rejected' }, 403);
      }
      const body = await readOAuthJson(req);
      const redirect = body.redirect;
      const registrationInput = Object.fromEntries(
        Object.entries(body).filter(([key]) => key !== 'redirect'),
      );
      const input = googleRegistrationInput(registrationInput);
      const D = await getDb();
      await assertGoogleAuthIndexes(D);
      await assertGoogleRegistrationIndexes(D);
      if (await getSessionUser(req, D)) return json({ error: 'Sign out first' }, 409);
      if (!await reserveOAuthStart(D)) return json({ error: 'Too many attempts' }, 429);
      if (!acceptancePatch(input.agreements, await registrationPolicies(D))) {
        return json({
          error: 'Review and accept all three current policies before registering',
          code: 'POLICY_ACCEPTANCE_REQUIRED',
        }, 409);
      }
      const challenge = createOidcChallenge();
      await D.collection('google_oauth_states').insertOne({
        _id: hash(challenge.state),
        purpose: 'signup',
        role: input.role,
        input,
        redirect: safeGoogleRedirect(
          redirect,
          input.role === 'pro' ? '/pro/dashboard' : '/client/dashboard',
        ),
        browserHash: hash(challenge.browserBinding),
        nonce: challenge.nonce,
        verifier: challenge.verifier,
        expiresAt: new Date(Date.now() + 300000),
      });
      const response = json({
        authorizationUrl: googleAuthorizationUrl(config, challenge, 'signup'),
        mode: config.mode,
      });
      response.headers.append('Set-Cookie', oauthCookie(challenge.browserBinding));
      return response;
    } catch {
      return json({ error: 'Google signup unavailable' }, 503);
    }
  }

  async function callback(req) {
    let config;
    try { config = googleSignupConfig(env); } catch {}
    if (!config) return json({ error: 'Google signup unavailable' }, 503);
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
      const stateValue = params.get('state');
      const browserBinding = readOAuthCookie(req);
      if (!googleRequestMatchesOrigin(req, config.origin) ||
          url.pathname !== '/api/auth/google/signup/callback' ||
          params.getAll('state').length !== 1 || params.getAll('code').length !== 1 ||
          params.has('error') || !browserBinding) deny();
      const D = await getDb();
      await assertGoogleAuthIndexes(D);
      await assertGoogleRegistrationIndexes(D);
      if (await getSessionUser(req, D)) deny();
      const state = await consumeGoogleState(D, {
        state: stateValue, browserBinding, purpose: 'signup',
      });
      if (state.role !== state.input?.role ||
          !await reserveOAuthCallback(D)) deny();
      const input = googleRegistrationInput(state.input);
      const identity = await exchange({
        purpose: 'signup', code: params.get('code'),
        nonce: state.nonce, verifier: state.verifier, env,
      });
      const passwordHash = await hashPassword(randomBytes(32).toString('base64url'));
      const user = await transaction(D, (session) => registerGoogleAccount(D, session, {
        input,
        identity,
        passwordHash,
        location: locationForZip(input.zip),
      }));
      if (!user?.id || user.role !== input.role || user.email !== identity.email) deny();
      if (input.referralCode) {
        await recoverGoogleRegistrationReferral(D, user.id, redeemReferral).catch(() => {});
      }
      const cookies = await issueCookies(user);
      if (!Array.isArray(cookies) || cookies.length !== 2 ||
          cookies.some((cookie) => typeof cookie !== 'string' || !cookie.includes('HttpOnly'))) deny();
      const next = safeGoogleRedirect(
        state.redirect,
        input.role === 'pro' ? '/pro/dashboard' : '/client/dashboard',
      );
      return redirect(completePath(input.role, next), cookies);
    } catch {
      return redirect('/auth/google/signup/result');
    }
  }
  return { start, callback };
}
