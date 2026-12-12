// Resolve only an explicitly linked issuer/subject; never link by email alone.
import { createHash } from 'node:crypto';
import { GOOGLE_ISSUER } from './google-oidc.mjs';

const validId = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,255}$/.test(value);
const sameId = (left, right) => left != null && right != null &&
  (left === right || (typeof left.equals === 'function' && left.equals(right)));
const deny = () => { throw new Error('GOOGLE_ACCOUNT_REJECTED'); };

export function googleIdentityKey(identity) {
  if (identity?.issuer !== GOOGLE_ISSUER || !validId(identity.subject) ||
      identity.emailVerified !== true || typeof identity.email !== 'string') deny();
  return `google:${createHash('sha256')
    .update(JSON.stringify([identity.issuer, identity.subject])).digest('hex')}`;
}

async function unique(D, collection, query) {
  const rows = await D.collection(collection).find(query).limit(2).toArray();
  return rows.length === 1 ? rows[0] : null;
}

export async function resolveLinkedGoogleAccount(D, identity, role, { allowMock = false } = {}) {
  if (!['client', 'pro'].includes(role)) deny();
  const key = googleIdentityKey(identity);
  const link = await unique(D, 'google_auth_identities', { _id: key });
  if (!link || link.issuer !== identity.issuer || link.subject !== identity.subject ||
      link.status !== 'linked' || !validId(link.userId) || link.revokedAt !== null) deny();
  if ((link.mocked === true || identity.mocked === true) &&
      (!allowMock || link.mocked !== true || identity.mocked !== true)) deny();
  const accountLink = await unique(D, 'google_auth_identities', {
    userId: link.userId, status: 'linked',
  });
  if (accountLink?._id !== key) deny();
  const user = await unique(D, 'users', { id: link.userId });
  if (!user || user._id == null || user.role !== role ||
      (user.status != null && user.status !== 'active') ||
      !sameId(user._id, link.userRecordId) ||
      user.email !== identity.email ||
      !Number.isSafeInteger(user.tokenVersion ?? 0) || (user.tokenVersion ?? 0) < 0) deny();
  const emailOwner = await unique(D, 'users', { email: user.email });
  if (!sameId(emailOwner?._id, user._id)) deny();
  const profile = await unique(D, role === 'pro' ? 'pro_profiles' : 'client_profiles', {
    userId: user.id,
  });
  if (!profile || !validId(profile.id)) deny();
  return user;
}
