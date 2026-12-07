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
  if(await D.collection('login_attempts').findOne({identifier,_id:{$ne:rec._id}}))throw Error('Ambiguous login attempt identity');
  if (rec.lockedUntil && new Date(rec.lockedUntil).getTime() > Date.now()) {
    return { locked: true, retryAfterMs: new Date(rec.lockedUntil).getTime() - Date.now(), failedCount: rec.failedCount || 0 };
  }
  // Stale window → reset
  if (rec.lastFailedAt && Date.now() - new Date(rec.lastFailedAt).getTime() > ATTEMPT_WINDOW_MS) {
    return { locked: false, failedCount: 0 };
  }
  return { locked: false, failedCount: rec.failedCount || 0 };
}

export async function recordFailedAttempt(D, identifier, account=null, now=new Date()) {
  const c=D.collection('login_attempts');
  for(let i=0;i<32;i++){
    const rec=await c.findOne({identifier});
    if(rec&&await c.findOne({identifier,_id:{$ne:rec._id}}))throw Error('Ambiguous login attempt identity');
    if(rec?.lockedUntil&&+new Date(rec.lockedUntil)>+now)return {failedCount:rec.failedCount,locked:true,lockedUntil:rec.lockedUntil};
    const inWindow=rec?.lastFailedAt&&+now-+new Date(rec.lastFailedAt)<=ATTEMPT_WINDOW_MS;
    const failedCount=(inWindow?(rec.failedCount||0):0)+1,locked=failedCount>=MAX_FAILED_ATTEMPTS;
    const update={identifier,failedCount,lastFailedAt:now,lockedUntil:locked?new Date(+now+LOCKOUT_MS):null,attemptRevision:crypto.randomUUID()};
    if(locked&&!rec?.lockoutEmailPending&&account?._id!=null&&typeof account.id==='string'&&typeof account.email==='string'&&(account.status==null||account.status==='active')){
      update.lockoutEmailIntent={version:1,revision:crypto.randomUUID(),bucket:Math.floor(+now/LOCKOUT_MS),at:now,userId:account.id,userDocumentId:account._id,role:account.role,destination:account.email,tokenVersion:account.tokenVersion??0};
      update.lockoutEmailPending=true;update.lockoutEmailNextAt=now;
    }
    if(!rec){try{await c.insertOne({_id:'login-attempt:'+crypto.createHash('sha256').update(identifier).digest('hex'),...update});return {failedCount,locked,lockedUntil:update.lockedUntil};}catch(e){if(e.code!==11000)throw e;continue;}}
    const saved=await c.updateOne({_id:rec._id,identifier,attemptRevision:rec.attemptRevision??null,failedCount:rec.failedCount??null,lastFailedAt:rec.lastFailedAt??null,lockedUntil:rec.lockedUntil??null},{$set:update});
    if(saved.matchedCount===1)return {failedCount,locked,lockedUntil:update.lockedUntil};
  }
  throw Error('Login attempt contention');
}
export async function clearFailedAttempts(D, identifier) {
  const c=D.collection('login_attempts'),rec=await c.findOne({identifier});
  if(rec&&!await c.findOne({identifier,_id:{$ne:rec._id}}))await c.updateOne({_id:rec._id,identifier,attemptRevision:rec.attemptRevision??null,failedCount:rec.failedCount??null,lastFailedAt:rec.lastFailedAt??null},{$set:{failedCount:0,lastFailedAt:null,lockedUntil:null,attemptRevision:crypto.randomUUID()}});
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
