import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const reject = () => { throw new Error('GOOGLE_BUSINESS_TOKEN_REJECTED'); };
const TOKEN_VERSION = 1;

function tokenKey(env) {
  const encoded = env.GOOGLE_BUSINESS_TOKEN_ENCRYPTION_KEY;
  if (typeof encoded !== 'string' || encoded.length > 64) reject();
  let key;
  try {
    key = Buffer.from(encoded, encoded.includes('-') || encoded.includes('_') ? 'base64url' : 'base64');
  } catch {
    reject();
  }
  if (key.length !== 32) reject();
  const urlEncoded = key.toString('base64url');
  const standardEncoded = key.toString('base64');
  if (encoded !== urlEncoded && encoded !== standardEncoded) reject();
  return key;
}

export function assertGoogleRefreshTokenKey(env = process.env) {
  const key = tokenKey(env);
  key.fill(0);
  return true;
}

function tokenContext({ userRecordId, profileId }) {
  if (!userRecordId || typeof profileId !== 'string' || !profileId || profileId.length > 255) reject();
  return Buffer.from(JSON.stringify([String(userRecordId), profileId]), 'utf8');
}

export function encryptGoogleRefreshToken(refreshToken, context, env = process.env) {
  if (typeof refreshToken !== 'string' || refreshToken.length < 8 || refreshToken.length > 8192) reject();
  const key = tokenKey(env);
  const iv = randomBytes(12);
  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(tokenContext(context));
    const encrypted = Buffer.concat([cipher.update(refreshToken, 'utf8'), cipher.final()]);
    return {
      refreshTokenEncrypted: encrypted.toString('base64url'),
      refreshTokenIv: iv.toString('base64url'),
      refreshTokenTag: cipher.getAuthTag().toString('base64url'),
      refreshTokenKeyVersion: TOKEN_VERSION,
    };
  } finally {
    key.fill(0);
  }
}

export function decryptGoogleRefreshToken(record, context, env = process.env) {
  if (record?.refreshTokenKeyVersion !== TOKEN_VERSION ||
      typeof record.refreshTokenEncrypted !== 'string' ||
      typeof record.refreshTokenIv !== 'string' || typeof record.refreshTokenTag !== 'string') reject();
  const key = tokenKey(env);
  try {
    const iv = Buffer.from(record.refreshTokenIv, 'base64url');
    const tag = Buffer.from(record.refreshTokenTag, 'base64url');
    const encrypted = Buffer.from(record.refreshTokenEncrypted, 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || !encrypted.length ||
        encrypted.toString('base64url') !== record.refreshTokenEncrypted ||
        iv.toString('base64url') !== record.refreshTokenIv ||
        tag.toString('base64url') !== record.refreshTokenTag) reject();
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(tokenContext(context));
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(encrypted), decipher.final(),
    ]).toString('utf8');
  } catch {
    reject();
  } finally {
    key.fill(0);
  }
}
