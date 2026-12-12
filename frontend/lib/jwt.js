import jwt from 'jsonwebtoken';
import { sessionRecordClaims, validSessionRecord, validSessionVersion } from './session-record-binding.mjs';

function jwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error(
      'JWT_SECRET environment variable is not set. ' +
      'Set a strong random secret (e.g. openssl rand -hex 32) before starting the server.'
    );
  }
  return secret;
}
// Compilation evaluates route modules but must not require runtime secrets
// (same build-phase signal as lib/build-safety.mjs). A running server still
// fails closed at load, and every sign/verify re-checks the secret.
const BUILD_PHASE = process.env.PUNCHLISTINGS_BUILD === '1' || process.env.NEXT_PHASE === 'phase-production-build';
if (!BUILD_PHASE) jwtSecret();
const JWT_ALGORITHM = 'HS256';
const ACCESS_TOKEN_EXPIRES = '7d';
const REFRESH_TOKEN_EXPIRES = '30d';

export function signAccessToken(user, { bindRecord = false } = {}) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, type: 'access', tv: user.tokenVersion || 0,
      ...sessionRecordClaims(user, bindRecord) },
    jwtSecret(),
    { algorithm: JWT_ALGORITHM, expiresIn: ACCESS_TOKEN_EXPIRES }
  );
}

// Preview tokens are intentionally rejected by all access and refresh guards.
export function signPreviewToken(user,actor) {
  return jwt.sign({sub:user.id,role:user.role,type:'preview',actorId:actor.id,tv:user.tokenVersion||0},
    jwtSecret(),{algorithm:JWT_ALGORITHM,expiresIn:'5m'});
}

export function signRefreshToken(user, { bindRecord = false } = {}) {
  return jwt.sign(
    { sub: user.id, type: 'refresh', tv: user.tokenVersion || 0,
      ...sessionRecordClaims(user, bindRecord) },
    jwtSecret(),
    { algorithm: JWT_ALGORITHM, expiresIn: REFRESH_TOKEN_EXPIRES }
  );
}

export function verifyToken(token) {
  const secret = jwtSecret();
  try {
    return jwt.verify(token, secret, { algorithms: [JWT_ALGORITHM] });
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
  if (match) {try{return decodeURIComponent(match[1]);}catch{return null;}}
  return null;
}

export async function getSessionUser(req, db) {
  const token = extractToken(req);
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload || payload.type !== 'access' || typeof payload.sub!=='string' || !payload.sub.trim()) return null;
  const col=db.collection('users');
  const row=await col.findOne({id:payload.sub},{projection:{password:0}});
  if(row?._id==null||await col.findOne({id:payload.sub,_id:{$ne:row._id}},{projection:{_id:1}}))return null;
  const {_id,password,...user}=row;
  if((user.status!=null&&user.status!=='active')||!['client','pro','admin','subAdmin','moderator'].includes(user.role))return null;
  if((payload.role!==undefined&&payload.role!==user.role)||(payload.email!==undefined&&payload.email!==user.email))return null;
  // Invalidate sessions when tokenVersion bumps (e.g., after password reset)
  if(!validSessionVersion(payload,row)||!validSessionRecord(payload,row))return null;
  return user;
}

// Consent is mandatory at registration only. Session validity is independent
// of later policy revisions; role and record ownership remain handler checks.
export async function getUserFromRequest(req, db) {
  return getSessionUser(req,db);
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
