// Bind new federated sessions to the exact Mongo account document they used.
// Legacy password sessions remain valid until their existing token version expires.
export function accountRecordBinding(user) {
  const id = user?._id;
  if (typeof id === 'string' && id.length > 0 && id.length <= 512) return `string:${id}`;
  if (id?._bsontype === 'ObjectId' && typeof id.toHexString === 'function') {
    const hex = id.toHexString();
    if (/^[a-fA-F0-9]{24}$/.test(hex)) return `objectid:${hex.toLowerCase()}`;
  }
  return null;
}

export function validSessionRecord(payload, user) {
  if (!payload || !user) return false;
  if ((payload.role !== undefined && payload.role !== user.role) ||
      (payload.email !== undefined && payload.email !== user.email)) return false;
  if (!Object.hasOwn(payload, 'record')) return true;
  const record = accountRecordBinding(user);
  return ['client', 'pro'].includes(user.role) && record !== null && payload.record === record;
}

export function sessionRecordClaims(user, bindRecord = false) {
  if (!bindRecord) return {};
  const record = accountRecordBinding(user);
  if (!record || !['client', 'pro'].includes(user.role)) {
    throw new Error('ACCOUNT_RECORD_BINDING_REQUIRED');
  }
  return { email: user.email, role: user.role, record };
}

export function validSessionVersion(payload, user) {
  const version = user?.tokenVersion ?? 0;
  const claimed = payload?.tv ?? 0;
  return Number.isSafeInteger(version) && version >= 0 &&
    Number.isSafeInteger(claimed) && claimed === version;
}
