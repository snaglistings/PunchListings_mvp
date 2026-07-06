import crypto from 'crypto';

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;     // 15 minutes
export const ATTEMPT_WINDOW_MS = 15 * 60 * 1000; // attempts counted in last 15 min
export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

export function clientIp(req) {
  const xf = req.headers.get('x-forwarded-for') || '';
  if (xf) return xf.split(',')[0].trim();
  return req.headers.get('x-real-ip') || 'unknown';
}

export function attemptIdentifier(email, ip) {
  return `${(email || '').toLowerCase()}:${ip}`;
}

// Returns { locked: bool, retryAfterMs?: number, failedCount: number }
export async function checkLockout(D, identifier) {
  const rec = await D.collection('login_attempts').findOne({ identifier });
  if (!rec) return { locked: false, failedCount: 0 };
  if (rec.lockedUntil && new Date(rec.lockedUntil).getTime() > Date.now()) {
    return { locked: true, retryAfterMs: new Date(rec.lockedUntil).getTime() - Date.now(), failedCount: rec.failedCount || 0 };
  }
  // Stale window → reset
  if (rec.lastFailedAt && Date.now() - new Date(rec.lastFailedAt).getTime() > ATTEMPT_WINDOW_MS) {
    return { locked: false, failedCount: 0 };
  }
  return { locked: false, failedCount: rec.failedCount || 0 };
}

export async function recordFailedAttempt(D, identifier) {
  const rec = await D.collection('login_attempts').findOne({ identifier });
  const inWindow = rec?.lastFailedAt && Date.now() - new Date(rec.lastFailedAt).getTime() <= ATTEMPT_WINDOW_MS;
  const failedCount = (inWindow ? (rec?.failedCount || 0) : 0) + 1;
  const update = { identifier, failedCount, lastFailedAt: new Date() };
  if (failedCount >= MAX_FAILED_ATTEMPTS) {
    update.lockedUntil = new Date(Date.now() + LOCKOUT_MS);
  }
  await D.collection('login_attempts').updateOne(
    { identifier },
    { $set: update },
    { upsert: true }
  );
  return { failedCount, locked: failedCount >= MAX_FAILED_ATTEMPTS, lockedUntil: update.lockedUntil };
}

export async function clearFailedAttempts(D, identifier) {
  await D.collection('login_attempts').deleteOne({ identifier });
}

// Reset-token helpers — store SHA-256 hash, not the raw token
export function generateResetToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Idempotent index creation
let indexesEnsured = false;
export async function ensureAuthIndexes(D) {
  if (indexesEnsured) return;
  try {
    await D.collection('login_attempts').createIndex({ identifier: 1 }, { unique: true });
    await D.collection('password_reset_tokens').createIndex({ tokenHash: 1 }, { unique: true });
    await D.collection('password_reset_tokens').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    indexesEnsured = true;
  } catch (_) {}
}
