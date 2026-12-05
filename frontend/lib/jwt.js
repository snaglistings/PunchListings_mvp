import {currentPolicies,hasCurrentAcceptance} from './legal-policies.mjs';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  throw new Error(
    'JWT_SECRET environment variable is not set. ' +
    'Set a strong random secret (e.g. openssl rand -hex 32) before starting the server.'
  );
}
const JWT_ALGORITHM = 'HS256';
const ACCESS_TOKEN_EXPIRES = '7d';
const REFRESH_TOKEN_EXPIRES = '30d';

export function signAccessToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, type: 'access', tv: user.tokenVersion || 0 },
    JWT_SECRET,
    { algorithm: JWT_ALGORITHM, expiresIn: ACCESS_TOKEN_EXPIRES }
  );
}

// Preview tokens are intentionally rejected by all access and refresh guards.
export function signPreviewToken(user,actor) {
  return jwt.sign({sub:user.id,role:user.role,type:'preview',actorId:actor.id,tv:user.tokenVersion||0},
    JWT_SECRET,{algorithm:JWT_ALGORITHM,expiresIn:'5m'});
}

export function signRefreshToken(user) {
  return jwt.sign(
    { sub: user.id, type: 'refresh', tv: user.tokenVersion || 0 },
    JWT_SECRET,
    { algorithm: JWT_ALGORITHM, expiresIn: REFRESH_TOKEN_EXPIRES }
  );
}

export function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET, { algorithms: [JWT_ALGORITHM] });
  } catch (_) {
    return null;
  }
}

export function extractToken(req) {
  // Try Authorization header first
  const auth = req.headers.get('authorization') || req.headers.get('Authorization');
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7);
  // Fall back to httpOnly cookie
  const cookieHeader = req.headers.get('cookie') || '';
  const match = cookieHeader.match(/(?:^|;\s*)pl_access_token=([^;]+)/);
  if (match) return decodeURIComponent(match[1]);
  return null;
}

export async function getSessionUser(req, db) {
  const token = extractToken(req);
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload || payload.type !== 'access') return null;
  const user = await db.collection('users').findOne({ id: payload.sub }, { projection: { _id: 0, password: 0 } });
  if (!user || (user.status != null && user.status !== 'active')) return null;
  // Invalidate sessions when tokenVersion bumps (e.g., after password reset)
  if ((user.tokenVersion || 0) !== (payload.tv || 0)) return null;
  return user;
}

// Only the consent endpoint may use the restricted pre-acceptance session.
export async function getUserFromRequest(req, db) {
  const user=await getSessionUser(req,db);
  if(!user)return null;
  return hasCurrentAcceptance(user,await currentPolicies(db))?user:null;
}

export function buildAuthCookies(accessToken, refreshToken) {
  const accessMaxAge = 7 * 24 * 60 * 60; // 7 days
  const refreshMaxAge = 30 * 24 * 60 * 60; // 30 days
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return [
    `pl_access_token=${accessToken}; HttpOnly; Path=/; Max-Age=${accessMaxAge}; SameSite=Lax${secure}`,
    `pl_refresh_token=${refreshToken}; HttpOnly; Path=/; Max-Age=${refreshMaxAge}; SameSite=Lax${secure}`,
  ];
}

export function clearAuthCookies() {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return [
    `pl_access_token=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax${secure}`,
    `pl_refresh_token=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax${secure}`,
  ];
}
