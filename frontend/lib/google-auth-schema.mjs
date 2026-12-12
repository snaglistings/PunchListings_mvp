// Required pre-provisioned schema contracts. Request handlers never create indexes.
export const GOOGLE_AUTH_INDEXES = Object.freeze({
  google_oauth_states: [
    { key: { expiresAt: 1 }, name: 'google_oauth_state_expiry', expireAfterSeconds: 0 },
  ],
  google_oauth_start_limits: [
    { key: { expiresAt: 1 }, name: 'google_oauth_rate_expiry', expireAfterSeconds: 0 },
  ],
  google_auth_identities: [
    { key: { userId: 1 }, name: 'google_identity_one_per_user', unique: true },
  ],
});

export async function assertGoogleAuthIndexes(D) {
  for (const [collection, expected] of Object.entries(GOOGLE_AUTH_INDEXES)) {
    const actual = await D.collection(collection).listIndexes().toArray();
    for (const spec of expected) {
      const matches = actual.filter((index) =>
        index.name === spec.name &&
        JSON.stringify(index.key) === JSON.stringify(spec.key) &&
        (spec.unique !== true || index.unique === true) &&
        (!Object.hasOwn(spec, 'expireAfterSeconds') ||
          index.expireAfterSeconds === spec.expireAfterSeconds) &&
        index.sparse !== true && index.partialFilterExpression === undefined &&
        index.hidden !== true);
      if (matches.length !== 1) throw new Error('GOOGLE_AUTH_STORAGE_UNQUALIFIED');
    }
  }
}
