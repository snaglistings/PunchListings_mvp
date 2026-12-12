import { buildAuthCookies, signAccessToken, signRefreshToken } from './jwt.js';

export function issueGoogleAuthCookies(user) {
  if (!user || !['client', 'pro'].includes(user.role) ||
      typeof user.id !== 'string' || !user.id || user._id == null ||
      (user.status != null && user.status !== 'active')) {
    throw new Error('GOOGLE_SESSION_REJECTED');
  }
  return buildAuthCookies(
    signAccessToken(user, { bindRecord: true }),
    signRefreshToken(user, { bindRecord: true }),
  );
}
