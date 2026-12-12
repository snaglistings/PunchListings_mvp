// Server-only Google OIDC transport. Disabled unless production approval is explicit.
import {
  createHash, createPublicKey, randomBytes, timingSafeEqual, verify,
} from 'node:crypto';

export const GOOGLE_ISSUER = 'https://accounts.google.com';
const reject = () => { throw new Error('GOOGLE_OIDC_REJECTED'); };
const opaque = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const digest = (value) => createHash('sha256').update(value).digest('base64url');
const random = () => randomBytes(32).toString('base64url');
const jwksCaches = new WeakMap();

function callbackPath(purpose) {
  return purpose === 'business'
    ? '/api/auth/google/business/callback'
    : purpose === 'link'
      ? '/api/auth/google/link/callback'
      : purpose === 'signup'
        ? '/api/auth/google/signup/callback'
        : '/api/auth/google/callback';
}

function appOrigin(env) {
  let origin;
  try { origin = new URL(env.APP_ORIGIN); } catch { reject(); }
  if (origin.origin !== env.APP_ORIGIN || origin.username || origin.password ||
      origin.search || origin.hash) reject();
  return origin;
}

export function googleRequestOrigin(req) {
  let request;
  try {
    request = new URL(req.url);
  } catch {
    return null;
  }
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0].trim();
  const host = (forwardedHost || req.headers.get('host') || request.host).toLowerCase();
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0].trim();
  const protocol = (forwardedProto || request.protocol.slice(0, -1)).toLowerCase();
  if (!host || !['http', 'https'].includes(protocol)) return null;
  return `${protocol}://${host}`;
}

export function googleRequestMatchesOrigin(req, origin) {
  let expected;
  try { expected = new URL(origin); } catch { return false; }
  return expected.origin === googleRequestOrigin(req);
}

export function googleOAuthMockEnabled(env = process.env, purpose = 'login') {
  if (!['login', 'signup', 'link'].includes(purpose) ||
      env.APP_ENV !== 'isolated' || env.CONFIRM_ISOLATED_STAGING !== 'true' ||
      env.GOOGLE_OAUTH_MODE !== 'mock' || env.GOOGLE_OAUTH_MOCK_ENABLED !== 'true' ||
      env.GOOGLE_OAUTH_LIVE_APPROVED !== 'false' ||
      env.GOOGLE_OAUTH_CLIENT_ID || env.GOOGLE_OAUTH_CLIENT_SECRET) return false;
  try {
    const origin = appOrigin(env);
    return origin.protocol === 'https:' ||
      (origin.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname));
  } catch {
    return false;
  }
}

export function googleOidcConfig(env = process.env, purpose = 'login') {
  if (!['login', 'signup', 'link', 'business'].includes(purpose)) reject();
  if (googleOAuthMockEnabled(env, purpose)) {
    const origin = appOrigin(env).origin;
    return {
      mode: 'mock',
      clientId: 'isolated-mock-client',
      secret: '',
      origin,
      redirectUri: origin + callbackPath(purpose),
    };
  }
  if (env.APP_ENV !== 'production' || env.NODE_ENV !== 'production') return null;
  const business = purpose === 'business';
  if (business
    ? env.GOOGLE_BUSINESS_MODE !== 'live' || env.GOOGLE_BUSINESS_ENABLED !== 'true' ||
      env.GOOGLE_BUSINESS_LIVE_APPROVED !== 'true'
    : env.GOOGLE_OAUTH_MODE !== 'live' || env.GOOGLE_OAUTH_LIVE_APPROVED !== 'true') return null;
  const clientId = business ? env.GOOGLE_BUSINESS_CLIENT_ID : env.GOOGLE_OAUTH_CLIENT_ID;
  const secret = business ? env.GOOGLE_BUSINESS_CLIENT_SECRET : env.GOOGLE_OAUTH_CLIENT_SECRET;
  if (typeof clientId !== 'string' || !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId) ||
      typeof secret !== 'string' || !secret.trim()) reject();
  const origin = appOrigin(env);
  if (origin.protocol !== 'https:' || origin.origin !== env.APP_ORIGIN ||
      origin.username || origin.password || origin.search || origin.hash) reject();
  return { mode: 'live', clientId, secret, origin: origin.origin, redirectUri: origin.origin + callbackPath(purpose) };
}

export function createOidcChallenge() {
  const state = random();
  const nonce = random();
  const verifier = random();
  return {
    state, nonce, verifier, browserBinding: random(),
    challenge: digest(verifier),
  };
}

export function googleAuthorizationUrl(config, challenge, purpose = 'login') {
  if (!config || !['login', 'signup', 'link', 'business'].includes(purpose) ||
      !opaque(challenge?.state) || !opaque(challenge?.nonce) ||
      !opaque(challenge?.verifier) || challenge.challenge !== digest(challenge.verifier)) reject();
  if (config.mode === 'mock') {
    const url = new URL('/api/auth/google/mock/authorize', config.origin);
    url.searchParams.set('purpose', purpose);
    url.searchParams.set('state', challenge.state);
    return url.href;
  }
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  for (const [key, value] of Object.entries({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: purpose === 'business'
      ? 'openid email profile https://www.googleapis.com/auth/business.manage'
      : 'openid email profile',
    state: challenge.state,
    nonce: challenge.nonce,
    code_challenge: challenge.challenge,
    code_challenge_method: 'S256',
    prompt: ['link', 'business'].includes(purpose) ? 'consent select_account' : 'select_account',
    access_type: purpose === 'business' ? 'offline' : 'online',
  })) url.searchParams.set(key, value);
  return url.href;
}

export function createGoogleMockCode({ purpose, email, subject } = {}, env = process.env) {
  if (!googleOAuthMockEnabled(env, purpose) ||
      typeof email !== 'string' || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof subject !== 'string' || !/^[A-Za-z0-9_-]{1,255}$/.test(subject)) reject();
  return `mock.${Buffer.from(JSON.stringify({
    purpose, email: email.trim().toLowerCase(), subject, emailVerified: true, mocked: true,
  }), 'utf8').toString('base64url')}`;
}

function decodeGoogleMockCode(code, purpose, env) {
  if (!googleOAuthMockEnabled(env, purpose) || typeof code !== 'string' ||
      !code.startsWith('mock.') || code.length > 2048) reject();
  let value;
  try {
    const encoded = code.slice(5);
    if (!/^[A-Za-z0-9_-]+$/.test(encoded)) reject();
    value = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (Buffer.from(encoded, 'base64url').toString('base64url') !== encoded) reject();
  } catch {
    reject();
  }
  if (!value || value.purpose !== purpose || value.mocked !== true ||
      value.emailVerified !== true ||
      typeof value.email !== 'string' || value.email !== value.email.toLowerCase() ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email) ||
      typeof value.subject !== 'string' || !/^[A-Za-z0-9_-]{1,255}$/.test(value.subject)) reject();
  return Object.freeze({
    issuer: GOOGLE_ISSUER,
    subject: value.subject,
    email: value.email,
    emailVerified: true,
    mocked: true,
    mode: 'mock',
  });
}

function decodeSegment(segment) {
  if (typeof segment !== 'string' || !/^[A-Za-z0-9_-]+$/.test(segment)) reject();
  const bytes = Buffer.from(segment, 'base64url');
  if (bytes.toString('base64url') !== segment) reject();
  const value = JSON.parse(bytes.toString('utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) reject();
  return value;
}

export function verifyGoogleIdToken(token, { keys, clientId, nonce, now = Math.floor(Date.now() / 1000) } = {}) {
  try {
    if (typeof token !== 'string' || token.length > 16384 || !opaque(nonce) ||
        typeof clientId !== 'string' || !clientId || !Number.isSafeInteger(now)) reject();
    const parts = token.split('.');
    if (parts.length !== 3 || !/^[A-Za-z0-9_-]+$/.test(parts[2])) reject();
    const header = decodeSegment(parts[0]);
    const claims = decodeSegment(parts[1]);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid ||
        header.crit !== undefined || header.jku !== undefined || header.jwk !== undefined ||
        header.x5u !== undefined) reject();
    const matches = Array.isArray(keys) ? keys.filter((key) => key?.kid === header.kid) : [];
    if (matches.length !== 1) reject();
    const jwk = matches[0];
    if (jwk.kty !== 'RSA' || (jwk.use !== undefined && jwk.use !== 'sig') ||
        (jwk.alg !== undefined && jwk.alg !== 'RS256')) reject();
    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
    if (publicKey.asymmetricKeyType !== 'rsa' ||
        publicKey.asymmetricKeyDetails.modulusLength < 2048 ||
        !verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), publicKey, Buffer.from(parts[2], 'base64url'))) reject();
    if (!['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) ||
        claims.aud !== clientId || (claims.azp !== undefined && claims.azp !== clientId) ||
        !Number.isSafeInteger(claims.exp) || claims.exp <= now ||
        !Number.isSafeInteger(claims.iat) || claims.iat > now + 60 ||
        now - claims.iat > 600 || claims.exp <= claims.iat ||
        claims.exp - claims.iat > 3600 ||
        (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now)) ||
        !opaque(claims.nonce) || claims.nonce.length !== nonce.length ||
        !timingSafeEqual(Buffer.from(claims.nonce), Buffer.from(nonce)) ||
        typeof claims.sub !== 'string' || !/^[A-Za-z0-9_-]{1,255}$/.test(claims.sub) ||
        claims.email_verified !== true || typeof claims.email !== 'string' ||
        claims.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(claims.email)) reject();
    return Object.freeze({
      issuer: GOOGLE_ISSUER,
      subject: claims.sub,
      email: claims.email.trim().toLowerCase(),
      emailVerified: true,
    });
  } catch {
    reject();
  }
}

async function boundedJson(response, limit = 131072) {
  if (!response?.ok || !response.body) reject();
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) reject();
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) reject();
  return parsed;
}

async function googleJwks(fetchImpl, { force = false } = {}) {
  const now = Date.now();
  const cached = jwksCaches.get(fetchImpl);
  if (!force && cached && cached.expiresAt > now) return cached.keys;
  const response = await fetchImpl(
    'https://www.googleapis.com/oauth2/v3/certs',
    {
      redirect: 'error', cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    },
  );
  const data = await boundedJson(response);
  if (!Array.isArray(data.keys) || !data.keys.length || data.keys.length > 100) reject();
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAge = cacheControl.match(/(?:^|,)\s*max-age=(\d+)\s*(?:,|$)/i);
  const age = Number(response.headers.get('age') || 0);
  if (!/no-store/i.test(cacheControl) && maxAge && Number.isSafeInteger(age)) {
    const seconds = Math.min(3600, Math.max(0, Number(maxAge[1]) - age));
    if (seconds > 0) jwksCaches.set(fetchImpl, { keys: data.keys, expiresAt: now + seconds * 1000 });
  }
  return data.keys;
}

export async function exchangeGoogleCode({
  code, verifier, nonce, purpose = 'login', env = process.env, fetchImpl = globalThis.fetch,
} = {}) {
  try {
    const config = googleOidcConfig(env, purpose);
    if (config?.mode === 'mock') return decodeGoogleMockCode(code, purpose, env);
    if (!config || typeof code !== 'string' || !code || code.length > 2048 ||
        /[\s\x00-\x1f]/.test(code) || !opaque(verifier) || !opaque(nonce) ||
        typeof fetchImpl !== 'function') reject();
    const body = new URLSearchParams({
      code, client_id: config.clientId, client_secret: config.secret,
      redirect_uri: config.redirectUri, grant_type: 'authorization_code',
      code_verifier: verifier,
    });
    const options = {
      method: 'POST', body, redirect: 'error', cache: 'no-store',
      headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(7000),
    };
    const tokenResponse = await boundedJson(await fetchImpl(
      'https://oauth2.googleapis.com/token', options,
    ));
    if (typeof tokenResponse.id_token !== 'string') reject();
    const tokenHeader = decodeSegment(tokenResponse.id_token.split('.')[0]);
    let keys = await googleJwks(fetchImpl);
    if (!keys.some((key) => key?.kid === tokenHeader.kid)) {
      keys = await googleJwks(fetchImpl, { force: true });
    }
    return verifyGoogleIdToken(tokenResponse.id_token, { keys, clientId: config.clientId, nonce });
  } catch {
    reject();
  }
}

export async function exchangeGoogleBusinessCode({
  code, verifier, nonce, env = process.env, fetchImpl = globalThis.fetch,
} = {}) {
  try {
    const config = googleOidcConfig(env, 'business');
    if (!config || typeof code !== 'string' || !code || code.length > 2048 ||
        /[\s\x00-\x1f]/.test(code) || !opaque(verifier) || !opaque(nonce) ||
        typeof fetchImpl !== 'function') reject();
    const body = new URLSearchParams({
      code, client_id: config.clientId, client_secret: config.secret,
      redirect_uri: config.redirectUri, grant_type: 'authorization_code',
      code_verifier: verifier,
    });
    const tokenResponse = await boundedJson(await fetchImpl(
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST', body, redirect: 'error', cache: 'no-store',
        headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(7000),
      },
    ));
    const scopes = typeof tokenResponse.scope === 'string' ? tokenResponse.scope.split(/\s+/) : [];
    if (typeof tokenResponse.id_token !== 'string' ||
        typeof tokenResponse.access_token !== 'string' || !tokenResponse.access_token ||
        typeof tokenResponse.refresh_token !== 'string' || !tokenResponse.refresh_token ||
        !Number.isSafeInteger(tokenResponse.expires_in) ||
        tokenResponse.expires_in < 60 || tokenResponse.expires_in > 3600 ||
        !scopes.includes('https://www.googleapis.com/auth/business.manage')) reject();
    const tokenHeader = decodeSegment(tokenResponse.id_token.split('.')[0]);
    let keys = await googleJwks(fetchImpl);
    if (!keys.some((key) => key?.kid === tokenHeader.kid)) {
      keys = await googleJwks(fetchImpl, { force: true });
    }
    const identity = verifyGoogleIdToken(tokenResponse.id_token, {
      keys, clientId: config.clientId, nonce,
    });
    return Object.freeze({
      identity,
      accessToken: tokenResponse.access_token,
      refreshToken: tokenResponse.refresh_token,
      expiresIn: tokenResponse.expires_in,
    });
  } catch {
    reject();
  }
}
