// Durable OAuth state, browser binding, and short-window abuse limits.
import { createHash } from 'node:crypto';
import { createOidcChallenge } from './google-oidc.mjs';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const opaque = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const deny = () => { throw new Error('OAUTH_STATE_REJECTED'); };

async function reserve(D, now, accountId, kind) {
  if (!Number.isSafeInteger(now) || now < 0 ||
      (accountId !== null && (typeof accountId !== 'string' || !accountId || accountId.length > 255))) deny();
  const window = Math.floor(now / 60000);
  const key = `${kind === 'callback' ? 'callback:' : ''}${accountId === null ? 'global' : `account:${hash(accountId)}`}:${window}`;
  const max = accountId === null ? 30 : 5;
  const collection = D.collection('google_oauth_start_limits');
  try {
    await collection.updateOne(
      { _id: key },
      { $setOnInsert: { attempts: 0, expiresAt: new Date((window + 2) * 60000) } },
      { upsert: true },
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
  }
  const updated = await collection.updateOne(
    { _id: key, attempts: { $type: ['int', 'long'], $gte: 0, $lt: max } },
    { $inc: { attempts: 1 } },
  );
  return updated.modifiedCount === 1;
}

export const reserveOAuthStart = (D, now = Date.now(), accountId = null) =>
  reserve(D, now, accountId, 'start');
export const reserveOAuthCallback = (D, now = Date.now(), accountId = null) =>
  reserve(D, now, accountId, 'callback');

export async function readOAuthJson(req, maxBytes = 8192) {
  if (!req?.body || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 8192) deny();
  const reader = req.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > maxBytes) deny();
      chunks.push(Buffer.from(result.value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) deny();
  return value;
}

export async function createGoogleState(D, {
  purpose, role, input, actor, profile, placeId, publicDisplayApproved,
  expectedRevision, redirect, now = Date.now(),
} = {}) {
  if (!['login', 'signup', 'link', 'business'].includes(purpose) ||
      !['client', 'pro'].includes(role) || !Number.isSafeInteger(now) || now < 0) deny();
  const challenge = createOidcChallenge();
  const row = {
    _id: hash(challenge.state), purpose, role,
    browserHash: hash(challenge.browserBinding),
    nonce: challenge.nonce, verifier: challenge.verifier,
    expiresAt: new Date(now + 300000),
  };
  if (purpose === 'signup') row.input = input;
  if (purpose === 'login' || purpose === 'signup') {
    row.redirect = safeGoogleRedirect(redirect, role === 'pro' ? '/pro/dashboard' : '/client/dashboard');
  }
  if (purpose === 'link' || purpose === 'business') {
    if (!actor?._id || typeof actor.id !== 'string' || typeof actor.email !== 'string' ||
        !Number.isSafeInteger(actor.tokenVersion ?? 0)) deny();
    Object.assign(row, {
      userId: actor.id, userRecordId: actor._id, email: actor.email,
      tokenVersion: actor.tokenVersion ?? 0,
    });
  }
  if (purpose === 'business') {
    if (!profile?._id || typeof profile.id !== 'string' || typeof placeId !== 'string' ||
        typeof publicDisplayApproved !== 'boolean' ||
        (expectedRevision !== null && typeof expectedRevision !== 'string')) deny();
    Object.assign(row, {
      profileId: profile.id, profileRecordId: profile._id, placeId,
      publicDisplayApproved, expectedRevision,
    });
  }
  await D.collection('google_oauth_states').insertOne(row);
  return challenge;
}

export async function consumeGoogleState(D, {
  state, browserBinding, purpose, now = Date.now(),
} = {}) {
  if (!opaque(state) || !opaque(browserBinding) ||
      !['login', 'signup', 'link', 'business'].includes(purpose) ||
      !Number.isSafeInteger(now) || now < 0) deny();
  const row = await D.collection('google_oauth_states').findOneAndDelete({
    _id: hash(state),
    purpose,
    browserHash: hash(browserBinding),
    expiresAt: { $gt: new Date(now) },
  }, { includeResultMetadata: false });
  if (!row || !['client', 'pro'].includes(row.role) ||
      !opaque(row.nonce) || !opaque(row.verifier)) deny();
  return row;
}

export const createGoogleLoginState = (D, options = {}) =>
  createGoogleState(D, { ...options, purpose: 'login' });

export async function consumeGoogleLoginState(D, options = {}) {
  const row = await consumeGoogleState(D, { ...options, purpose: 'login' });
  return { role: row.role, nonce: row.nonce, verifier: row.verifier };
}

export function readOAuthCookie(req) {
  const cookies = (req.headers.get('cookie') || '').split(';')
    .map((value) => value.trim())
    .filter((value) => value.startsWith('__Host-pl_google_state='));
  if (cookies.length !== 1) return null;
  const value = cookies[0].slice('__Host-pl_google_state='.length);
  return opaque(value) ? value : null;
}

export function oauthCookie(binding = '') {
  if (binding && !opaque(binding)) deny();
  return `__Host-pl_google_state=${binding}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${binding ? 300 : 0}`;
}

export function safeGoogleRedirect(value, fallback) {
  if (typeof value !== 'string' || value.length > 2048 ||
      !value.startsWith('/') || value.startsWith('//') ||
      /[\r\n\\]/.test(value)) return fallback;
  try {
    const url = new URL(value, 'https://punchlistings.invalid');
    return url.origin === 'https://punchlistings.invalid'
      ? `${url.pathname}${url.search}${url.hash}`
      : fallback;
  } catch {
    return fallback;
  }
}
