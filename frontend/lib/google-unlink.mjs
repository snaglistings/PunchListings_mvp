// Local identity unlink only; no Google access token is stored for sign-in.
import { assertGoogleAuthIndexes } from './google-auth-schema.mjs';
import { reserveOAuthStart, readOAuthJson } from './google-oauth-state.mjs';

const deny = () => { throw new Error('GOOGLE_UNLINK_REJECTED'); };
const sameId = (left, right) => left != null && right != null &&
  (left === right || (typeof left.equals === 'function' && left.equals(right)));

export function googleUnlinkConfig(env = process.env) {
  if (env.APP_ENV !== 'production' || env.NODE_ENV !== 'production' ||
      env.GOOGLE_OAUTH_STORAGE_QUALIFIED !== 'true' ||
      env.GOOGLE_OAUTH_UNLINK_APPROVED !== 'true') return null;
  try {
    const origin = new URL(env.APP_ORIGIN);
    return origin.protocol === 'https:' && origin.origin === env.APP_ORIGIN
      ? origin.origin : null;
  } catch {
    return null;
  }
}

async function unique(D, collection, query, session) {
  const rows = await D.collection(collection).find(query, { session }).limit(2).toArray();
  return rows.length === 1 ? rows[0] : null;
}

export async function unlinkGoogleIdentity(D, session, {
  actor, password, comparePassword, now = new Date(),
} = {}) {
  if (!session?.inTransaction?.() || !['client', 'pro'].includes(actor?.role) ||
      typeof actor.id !== 'string' || typeof password !== 'string' || !password ||
      Buffer.byteLength(password, 'utf8') > 72 || typeof comparePassword !== 'function') deny();
  const user = await unique(D, 'users', { id: actor.id }, session);
  const version = user?.tokenVersion ?? 0;
  if (!user || user._id == null || user.email !== actor.email || user.role !== actor.role ||
      (user.status != null && user.status !== 'active') ||
      !Number.isSafeInteger(version) || version < 0 || version >= Number.MAX_SAFE_INTEGER ||
      version !== (actor.tokenVersion ?? 0) || user.verifiedEmail !== true ||
      typeof user.password !== 'string' || !await comparePassword(password, user.password)) deny();
  const emailOwner = await unique(D, 'users', { email: user.email }, session);
  if (!sameId(emailOwner?._id, user._id)) deny();
  const link = await unique(D, 'google_auth_identities', {
    userId: user.id, status: 'linked',
  }, session);
  if (!link || !sameId(link.userRecordId, user._id) || link.revokedAt !== null) deny();
  const revoked = await D.collection('google_auth_identities').updateOne(
    {
      _id: link._id, userId: user.id, userRecordId: user._id,
      status: 'linked', revokedAt: null,
    },
    { $set: { status: 'revoked', revokedAt: now, revocationReason: 'owner_unlink' } },
    { session },
  );
  if (revoked.matchedCount !== 1) deny();
  const changed = await D.collection('users').updateOne(
    {
      _id: user._id, id: user.id, email: user.email, role: user.role,
      status: user.status ?? null, tokenVersion: user.tokenVersion ?? null,
    },
    { $set: { tokenVersion: version + 1 } },
    { session },
  );
  if (changed.matchedCount !== 1) deny();
  return true;
}

export function createGoogleUnlinkHandler({
  getDb, getSessionUser, comparePassword, transaction, clearCookies, env = process.env,
}) {
  const reply = (body, status = 200) => Response.json(body, {
    status, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
  });
  return async function POST(req) {
    const origin = googleUnlinkConfig(env);
    if (!origin) return reply({ error: 'Google unlink unavailable' }, 503);
    if (req.headers.get('origin') !== origin ||
        !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')) {
      return reply({ error: 'Forbidden' }, 403);
    }
    try {
      const body = await readOAuthJson(req);
      if (Object.keys(body).length !== 1 || typeof body.password !== 'string' ||
          !body.password || Buffer.byteLength(body.password, 'utf8') > 72) {
        return reply({ error: 'Invalid request' }, 400);
      }
      const D = await getDb();
      await assertGoogleAuthIndexes(D);
      const actor = await getSessionUser(req, D);
      if (!actor || !['client', 'pro'].includes(actor.role)) return reply({ error: 'Forbidden' }, 403);
      const now = Date.now();
      if (!await reserveOAuthStart(D, now) ||
          !await reserveOAuthStart(D, now, actor.id)) {
        return reply({ error: 'Too many attempts' }, 429);
      }
      await transaction(D, (session) => unlinkGoogleIdentity(D, session, {
        actor, password: body.password, comparePassword, now: new Date(now),
      }));
      const response = reply({ ok: true, signInRequired: true });
      for (const cookie of clearCookies()) response.headers.append('Set-Cookie', cookie);
      return response;
    } catch {
      return reply({
        error: 'Unable to unlink Google account. Confirm your current password and verified email.',
      }, 409);
    }
  };
}
