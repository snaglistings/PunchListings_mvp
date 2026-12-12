// Linking is an explicit, reauthenticated action. Email alone never links identities.
import {
  googleAuthorizationUrl, googleOidcConfig, exchangeGoogleCode,
  googleOAuthMockEnabled, googleRequestMatchesOrigin,
} from './google-oidc.mjs';
import { googleIdentityKey } from './google-linked-account.mjs';
import { assertGoogleAuthIndexes } from './google-auth-schema.mjs';
import {
  createGoogleState, consumeGoogleState, oauthCookie, readOAuthCookie, readOAuthJson,
  reserveOAuthCallback, reserveOAuthStart,
} from './google-oauth-state.mjs';
import { contactVerified } from './account-verification.mjs';

const sameId = (left, right) => left != null && right != null &&
  (left === right || (typeof left.equals === 'function' && left.equals(right)));
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
const json = (body, status = 200) => Response.json(body, { status, headers });
const deny = () => { throw new Error('GOOGLE_LINK_REJECTED'); };

export function googleLinkConfig(env = process.env) {
  if (googleOAuthMockEnabled(env, 'link')) return googleOidcConfig(env, 'link');
  if (env.GOOGLE_OAUTH_LINK_APPROVED !== 'true' ||
      env.GOOGLE_OAUTH_STORAGE_QUALIFIED !== 'true') return null;
  return googleOidcConfig(env, 'link');
}

async function unique(D, collection, query, session) {
  const rows = await D.collection(collection).find(query, { session }).limit(2).toArray();
  return rows.length === 1 ? rows[0] : null;
}

async function currentAccount(D, actor) {
  if (!actor || !['client', 'pro'].includes(actor.role) || typeof actor.id !== 'string') deny();
  const user = await unique(D, 'users', { id: actor.id });
  if (!user || user._id == null || user.email !== actor.email ||
      user.role !== actor.role || (user.status != null && user.status !== 'active') ||
      !Number.isSafeInteger(user.tokenVersion ?? 0) ||
      (user.tokenVersion ?? 0) !== (actor.tokenVersion ?? 0) ||
      !contactVerified(user, 'email')) deny();
  const emailOwner = await unique(D, 'users', { email: user.email });
  if (!sameId(emailOwner?._id, user._id)) deny();
  return user;
}

export function createGoogleLinkHandlers({
  getDb, getSessionUser, comparePassword, transaction,
  env = process.env, exchange = exchangeGoogleCode,
}) {
  async function start(req) {
    try {
      const config = googleLinkConfig(env);
      if (!config) return json({ error: 'Google linking unavailable' }, 503);
      if (req.headers.get('origin') !== config.origin ||
          !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')) {
        return json({ error: 'Google linking rejected' }, 403);
      }
      const body = await readOAuthJson(req);
      if (typeof body.password !== 'string' || !body.password ||
          Buffer.byteLength(body.password, 'utf8') > 72 || Object.keys(body).length !== 1) {
        return json({ error: 'Google linking rejected' }, 400);
      }
      const D = await getDb();
      await assertGoogleAuthIndexes(D);
      const actor = await getSessionUser(req, D);
      const user = await currentAccount(D, actor);
      const now = Date.now();
      if (!await reserveOAuthStart(D, now) ||
          !await reserveOAuthStart(D, now, user.id)) {
        return json({ error: 'Too many attempts' }, 429);
      }
      if (typeof user.password !== 'string' ||
          !await comparePassword(body.password, user.password)) {
        return json({ error: 'Google linking rejected' }, 401);
      }
      const challenge = await createGoogleState(D, {
        purpose: 'link', role: user.role, actor: user, now,
      });
      const response = json({
        authorizationUrl: googleAuthorizationUrl(config, challenge, 'link'),
        mode: config.mode,
      });
      response.headers.append('Set-Cookie', oauthCookie(challenge.browserBinding));
      return response;
    } catch {
      return json({ error: 'Google linking unavailable' }, 503);
    }
  }

  async function callback(req) {
    let config;
    try { config = googleLinkConfig(env); } catch {}
    if (!config) return json({ error: 'Google linking unavailable' }, 503);
    const redirect = (path) => {
      const response = new Response(null, {
        status: 303,
        headers: { ...headers, Location: config.origin + path },
      });
      response.headers.append('Set-Cookie', oauthCookie());
      return response;
    };
    try {
      const url = new URL(req.url);
      const params = url.searchParams;
      const browserBinding = readOAuthCookie(req);
      if (!googleRequestMatchesOrigin(req, config.origin) ||
          url.pathname !== '/api/auth/google/link/callback' ||
          params.getAll('state').length !== 1 || params.getAll('code').length !== 1 ||
          params.has('error') || !browserBinding) deny();
      const D = await getDb();
      await assertGoogleAuthIndexes(D);
      const user = await currentAccount(D, await getSessionUser(req, D));
      const state = await consumeGoogleState(D, {
        state: params.get('state'), browserBinding, purpose: 'link',
      });
      if (state.userId !== user.id || !sameId(state.userRecordId, user._id) ||
          state.email !== user.email || state.role !== user.role ||
          state.tokenVersion !== (user.tokenVersion ?? 0) ||
          !await reserveOAuthCallback(D, Date.now(), user.id)) deny();
      const identity = await exchange({
        code: params.get('code'), verifier: state.verifier,
        nonce: state.nonce, purpose: 'link', env,
      });
      if (identity.email !== user.email || identity.emailVerified !== true) deny();
      const key = googleIdentityKey(identity);
      if (typeof transaction !== 'function') deny();
      await transaction(D, async (session) => {
        const current = await unique(D, 'users', {
          _id: user._id, id: user.id, email: user.email, role: user.role,
          status: user.status ?? null, tokenVersion: user.tokenVersion ?? null,
          verifiedEmail: true,
        }, session);
        if (!current || !contactVerified(current, 'email')) deny();
        const emailOwner = await unique(D, 'users', { email: current.email }, session);
        if (!sameId(emailOwner?._id, current._id)) deny();
        const identities = D.collection('google_auth_identities');
        const existing = await identities.findOne({ _id: key }, { session });
        if (existing) {
          if (existing.userId !== current.id || !sameId(existing.userRecordId, current._id) ||
              existing.status !== 'revoked' || existing.revokedAt == null) deny();
          const changed = await identities.updateOne(
            { _id: key, userId: current.id, userRecordId: current._id,
              status: 'revoked', revokedAt: existing.revokedAt },
            { $set: {
              status: 'linked', revokedAt: null, revocationReason: null,
              accountTokenVersion: current.tokenVersion ?? 0, linkedAt: new Date(),
            } },
            { session },
          );
          if (changed.matchedCount !== 1) deny();
        } else {
          await identities.insertOne({
            _id: key, issuer: identity.issuer, subject: identity.subject,
            userId: current.id, userRecordId: current._id,
            accountTokenVersion: current.tokenVersion ?? 0,
            status: 'linked', revokedAt: null, linkedAt: new Date(),
            ...(identity.mocked === true ? { mocked: true, mode: 'mock' } : {}),
          }, { session });
        }
      });
      return redirect(user.role === 'pro'
        ? '/pro/dashboard?google=linked'
        : '/client/dashboard?google=linked');
    } catch {
      return redirect('/auth/google/link/result');
    }
  }
  return { start, callback };
}
