import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import {
  decryptGoogleRefreshToken,
  encryptGoogleRefreshToken,
} from '../lib/google-business-profile-crypto.mjs';
import {
  googleBusinessProfileConfig,
  listGoogleBusinessLocations,
  listGoogleBusinessReviews,
  googleMapsLocationUrl,
} from '../lib/google-business-profile-provider.mjs';
import {
  createGoogleBusinessProfileHandlers,
} from '../lib/google-business-profile-handlers.mjs';
import {
  googleAuthorizationUrl,
  googleOidcConfig,
  createOidcChallenge,
  exchangeGoogleBusinessCode,
} from '../lib/google-oidc.mjs';
import { DEFAULT_PAGES, POLICY_FIELDS, policyView } from '../lib/legal-policies.mjs';
import { needsPolicySession } from '../lib/policy-boundary.mjs';

const encryptionKey = Buffer.alloc(32, 29).toString('base64url');
const productionEnv = {
  APP_ENV: 'production',
  NODE_ENV: 'production',
  APP_ORIGIN: 'https://punchlistings.example',
  GOOGLE_BUSINESS_MODE: 'live',
  GOOGLE_BUSINESS_ENABLED: 'true',
  GOOGLE_BUSINESS_LIVE_APPROVED: 'true',
  GOOGLE_BUSINESS_SCOPE_APPROVED: 'true',
  GOOGLE_BUSINESS_STORAGE_QUALIFIED: 'true',
  GOOGLE_BUSINESS_CLIENT_ID: 'business-client.apps.googleusercontent.com',
  GOOGLE_BUSINESS_CLIENT_SECRET: 'business-secret-fixture',
  GOOGLE_BUSINESS_TOKEN_ENCRYPTION_KEY: encryptionKey,
};
const mockEnv = {
  APP_ENV: 'isolated',
  CONFIRM_ISOLATED_STAGING: 'true',
  GOOGLE_BUSINESS_MODE: 'mock',
  GOOGLE_BUSINESS_ENABLED: 'true',
  GOOGLE_BUSINESS_LIVE_APPROVED: 'false',
};

function createSignedBusinessIdToken(nonce, audience) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'business-test-key', use: 'sig', alg: 'RS256' };
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'RS256', kid: jwk.kid });
  const payload = encode({
    iss: 'https://accounts.google.com',
    aud: audience,
    exp: now + 300,
    iat: now,
    nonce,
    sub: 'business-user-1',
    email: 'owner-business@example.com',
    email_verified: true,
  });
  const signature = sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url');
  return { token: `${header}.${payload}.${signature}`, jwk };
}

test('Business Profile refresh tokens use context-bound AES-256-GCM ciphertext', () => {
  const context = { userRecordId: 'user-record-1', profileId: 'profile-1' };
  const encrypted = encryptGoogleRefreshToken('synthetic-refresh-token', context, productionEnv);
  assert.equal(JSON.stringify(encrypted).includes('synthetic-refresh-token'), false);
  assert.equal(decryptGoogleRefreshToken(encrypted, context, productionEnv), 'synthetic-refresh-token');
  assert.throws(() => decryptGoogleRefreshToken(encrypted, { ...context, profileId: 'other-profile' }, productionEnv));
  const tampered = {
    ...encrypted,
    refreshTokenEncrypted: encrypted.refreshTokenEncrypted.replace(/^./, (value) => value === 'A' ? 'B' : 'A'),
  };
  assert.throws(() => decryptGoogleRefreshToken(tampered, context, productionEnv));
  assert.throws(() => encryptGoogleRefreshToken('synthetic-refresh-token', context, {
    ...productionEnv, GOOGLE_BUSINESS_TOKEN_ENCRYPTION_KEY: 'not-a-key',
  }));
});

test('Business Profile live mode is separately approved and mock mode is isolated only', () => {
  assert.equal(googleBusinessProfileConfig(productionEnv).mode, 'live');
  assert.equal(googleBusinessProfileConfig({ ...productionEnv, GOOGLE_BUSINESS_SCOPE_APPROVED: 'false' }), null);
  assert.equal(googleBusinessProfileConfig({ ...productionEnv, GOOGLE_BUSINESS_STORAGE_QUALIFIED: 'false' }), null);
  assert.equal(googleBusinessProfileConfig({ ...productionEnv, APP_ENV: 'staging' }), null);
  assert.equal(googleBusinessProfileConfig(mockEnv).mode, 'mock');
  assert.equal(googleBusinessProfileConfig({ ...mockEnv, APP_ENV: 'staging' }), null);
  assert.equal(googleBusinessProfileConfig({ ...mockEnv, CONFIRM_ISOLATED_STAGING: 'false' }), null);
});

test('Business Profile OAuth uses a separate client, callback and management scope', async () => {
  const config = googleOidcConfig(productionEnv, 'business');
  assert.equal(config.clientId, productionEnv.GOOGLE_BUSINESS_CLIENT_ID);
  assert.equal(config.redirectUri, `${productionEnv.APP_ORIGIN}/api/auth/google/business/callback`);
  const challenge = createOidcChallenge();
  const url = new URL(googleAuthorizationUrl(config, challenge, 'business'));
  assert.equal(url.searchParams.get('scope'), 'openid email profile https://www.googleapis.com/auth/business.manage');
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.match(url.searchParams.get('prompt'), /consent/);
  assert.equal(googleOidcConfig(productionEnv, 'login'), null);
  assert.equal(needsPolicySession('/api/auth/google/business/callback', 'GET'), false);
  assert.equal(needsPolicySession('/api/auth/google/business/start', 'POST'), true);

  const exchangeChallenge = createOidcChallenge();
  const signed = createSignedBusinessIdToken(exchangeChallenge.nonce, productionEnv.GOOGLE_BUSINESS_CLIENT_ID);
  const token = {
    id_token: signed.token,
    access_token: 'synthetic-access-token',
    refresh_token: 'synthetic-refresh-token',
    expires_in: 3600,
    scope: 'openid email profile https://www.googleapis.com/auth/business.manage',
  };
  const result = await exchangeGoogleBusinessCode({
    code: 'synthetic-code',
    nonce: exchangeChallenge.nonce,
    verifier: exchangeChallenge.verifier,
    env: productionEnv,
    fetchImpl: async (url, options) => {
      assert.equal(options.redirect, 'error');
      if (url === 'https://oauth2.googleapis.com/token') return Response.json(token);
      if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
        return Response.json({ keys: [signed.jwk] });
      }
      assert.fail('Unexpected provider URL');
    },
  });
  assert.equal(result.refreshToken, 'synthetic-refresh-token');
  await assert.rejects(exchangeGoogleBusinessCode({
    code: 'synthetic-code',
    nonce: exchangeChallenge.nonce,
    verifier: exchangeChallenge.verifier,
    env: { ...productionEnv, GOOGLE_BUSINESS_ENABLED: 'false' },
    fetchImpl: () => assert.fail('Disabled Business Profile must not call a provider'),
  }));
});

test('Business account and location access is scoped to fixed Google endpoints', async () => {
  const calls = [];
  const locations = await listGoogleBusinessLocations('synthetic-access-token', {
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.headers.get('Authorization'), 'Bearer synthetic-access-token');
      if (url.includes('accountmanagement.googleapis.com')) {
        return Response.json({ accounts: [{ name: 'accounts/abc', accountName: 'Fixture Account' }] });
      }
      return Response.json({
        locations: [{
          name: 'accounts/abc/locations/xyz',
          title: 'Fixture Location',
          metadata: { placeId: 'ChIJsynthetic' },
        }],
      });
    },
  });
  assert.equal(calls.length, 2);
  assert.equal(locations[0].locationName, 'accounts/abc/locations/xyz');
  assert.equal(googleMapsLocationUrl('ChIJsynthetic'),
    'https://www.google.com/maps/search/?api=1&query_place_id=ChIJsynthetic');

  await assert.rejects(listGoogleBusinessLocations('synthetic-access-token', {
    fetchImpl: async () => Response.json({ accounts: [{ name: 'accounts/../attacker', accountName: 'bad' }] }),
  }));
});

test('Business review preview normalizes duplicates and never exposes arbitrary provider links', async () => {
  let requestedUrl = '';
  const result = await listGoogleBusinessReviews({
    accountName: 'accounts/acct',
    locationName: 'accounts/acct/locations/place',
    accessToken: 'synthetic-access-token',
    fetchImpl: async (url, options) => {
      requestedUrl = url;
      assert.equal(options.headers.get('Authorization'), 'Bearer synthetic-access-token');
      return Response.json({
        reviews: [
          { reviewId: 'r1', reviewer: { displayName: 'Reviewer', profilePhotoUrl: 'javascript:alert(1)' }, starRating: 'FIVE', comment: 'Synthetic review' },
          { reviewId: 'r1', reviewer: { displayName: 'Duplicate' }, starRating: 'ONE', comment: 'duplicate' },
          { reviewId: 'r2', reviewer: { displayName: 'Anonymous' }, starRating: 'ZERO', comment: 'bad rating' },
        ],
        nextPageToken: 'next',
      });
    },
  });
  assert.equal(new URL(requestedUrl).hostname, 'mybusiness.googleapis.com');
  assert.equal(result.reviews.length, 1);
  assert.equal(result.reviews[0].profilePhotoUrl, null);
  assert.equal(result.reviews[0].rating, 5);
  assert.equal(result.hasMore, true);
});

function matches(doc, query = {}) {
  return Object.entries(query).every(([key, expected]) => {
    if (key === '$or') return expected.some((part) => matches(doc, part));
    const actual = doc?.[key];
    if (expected && typeof expected === 'object' && !(expected instanceof Date)) {
      return Object.entries(expected).every(([operator, value]) => {
        if (operator === '$in') return value.includes(actual);
        if (operator === '$gt') return actual > value;
        if (operator === '$gte') return actual >= value;
        if (operator === '$lt') return actual < value;
        if (operator === '$type') return value.includes('int') && Number.isInteger(actual);
        if (operator === '$exists') return (actual !== undefined) === value;
        if (operator === '$ne') return actual !== value;
        if (operator === '$eq') return actual === value;
        return false;
      });
    }
    return actual === expected || (actual instanceof Date && expected instanceof Date && actual.getTime() === expected.getTime());
  });
}

class MemoryCollection {
  constructor(database, name) {
    this.database = database;
    this.name = name;
    this.rows = database.rows[name] || (database.rows[name] = []);
  }
  find(query = {}) {
    const rows = this.rows.filter((row) => matches(row, query));
    return { limit: (count) => ({ toArray: async () => rows.slice(0, count) }), toArray: async () => rows };
  }
  async findOne(query = {}) { return this.rows.find((row) => matches(row, query)) || null; }
  async findOneAndDelete(query = {}) {
    const index = this.rows.findIndex((row) => matches(row, query));
    if (index < 0) return null;
    return this.rows.splice(index, 1)[0];
  }
  async insertOne(row) {
    if (this.rows.some((existing) => existing._id === row._id)) {
      const error = new Error('duplicate');
      error.code = 11000;
      throw error;
    }
    this.rows.push(structuredClone(row));
    this.database.writes.push(this.name);
    return { insertedId: row._id };
  }
  async replaceOne(query, replacement, { upsert = false } = {}) {
    const index = this.rows.findIndex((row) => matches(row, query));
    if (index < 0 && upsert) this.rows.push(structuredClone(replacement));
    else if (index >= 0) this.rows[index] = structuredClone(replacement);
    this.database.writes.push(this.name);
    return { matchedCount: index < 0 ? 0 : 1, upsertedCount: index < 0 && upsert ? 1 : 0 };
  }
  async updateOne(query, update, { upsert = false } = {}) {
    let row = this.rows.find((item) => matches(item, query));
    if (!row && upsert) {
      row = { _id: query._id };
      this.rows.push(row);
    }
    if (!row) return { matchedCount: 0, modifiedCount: 0 };
    if (update.$setOnInsert && !Object.hasOwn(row, 'attempts')) Object.assign(row, structuredClone(update.$setOnInsert));
    if (update.$set) Object.assign(row, structuredClone(update.$set));
    if (update.$inc) for (const [key, value] of Object.entries(update.$inc)) row[key] = (row[key] || 0) + value;
    if (update.$unset) for (const key of Object.keys(update.$unset)) delete row[key];
    this.database.writes.push(this.name);
    return { matchedCount: 1, modifiedCount: 1 };
  }
  async deleteOne(query) {
    const index = this.rows.findIndex((row) => matches(row, query));
    if (index < 0) return { deletedCount: 0 };
    this.rows.splice(index, 1);
    this.database.writes.push(this.name);
    return { deletedCount: 1 };
  }
  listIndexes() {
    const specs = {
      google_oauth_states: [{ key: { expiresAt: 1 }, name: 'google_oauth_state_expiry', expireAfterSeconds: 0 }],
      google_oauth_start_limits: [{ key: { expiresAt: 1 }, name: 'google_oauth_rate_expiry', expireAfterSeconds: 0 }],
      google_auth_identities: [{ key: { userId: 1 }, name: 'google_identity_one_per_user', unique: true }],
      google_business_associations: [
        { key: { userId: 1, status: 1 }, name: 'google_business_user_status' },
        { key: { status: 1, associationExpiresAt: 1 }, name: 'google_business_expiry_review' },
      ],
      google_business_pending: [{ key: { expiresAt: 1 }, name: 'google_business_pending_expiry', expireAfterSeconds: 0 }],
    };
    return { toArray: async () => [{ key: { _id: 1 }, name: '_id_' }, ...(specs[this.name] || [])] };
  }
}

class MemoryDatabase {
  constructor() {
    const now = new Date('2026-12-12T12:00:00.000Z');
    const policies = Object.entries(DEFAULT_PAGES)
      .filter(([slug]) => POLICY_FIELDS[slug])
      .map(([slug, value]) => ({ slug, ...value }));
    const user = {
      _id: 'user-record-1',
      id: 'pro-user-1',
      email: 'pro@example.com',
      role: 'pro',
      status: 'active',
      tokenVersion: 3,
      verifiedEmail: true,
      verifiedEmailAt: now,
      verifiedEmailDestination: 'pro@example.com',
    };
    for (const policy of policies) {
      user[POLICY_FIELDS[policy.slug]] = { at: now, version: policyView(policy.slug, policy).version };
    }
    const profile = { _id: 'profile-record-1', id: 'profile-1', userId: user.id, revision: 'profile-revision-1' };
    this.rows = {
      users: [user],
      pro_profiles: [profile],
      cms_pages: policies,
      reviews: [{ id: 'historic', source: 'native', rating: 2, comment: 'keep this review' }],
    };
    this.writes = [];
    this.collection = (name) => new MemoryCollection(this, name);
  }
}

test('professional mock association stays synthetic, isolated, separate, and removable', async () => {
  const D = new MemoryDatabase();
  let actor = D.rows.users[0];
  const handler = createGoogleBusinessProfileHandlers({
    getDb: async () => D,
    getSessionUser: async () => actor,
    env: mockEnv,
    transaction: async (_database, operation) => operation({}),
  });
  const origin = 'http://localhost:5000';
  const start = await handler.start(new Request(`${origin}/api/auth/google/business/start`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: '{}',
  }));
  assert.equal(start.status, 200);
  assert.equal((await start.json()).mocked, true);
  const locations = await handler.locations(new Request(`${origin}/api/pro/google-business/locations`, {
    headers: { origin },
  }));
  assert.equal(locations.status, 200);
  const options = await locations.json();
  assert.equal(options.mocked, true);
  assert.equal(options.locations[0].locationName, 'accounts/mock-account/locations/mock-location');
  const selected = await handler.select(new Request(`${origin}/api/pro/google-business/select`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({
      accountName: options.locations[0].accountName,
      locationName: options.locations[0].locationName,
    }),
  }));
  assert.equal(selected.status, 200);
  assert.equal((await selected.json()).mocked, true);
  const association = D.rows.google_business_associations[0];
  assert.equal(association.mocked, true);
  assert.equal(association.googleSubject, 'synthetic-business-subject');
  assert.equal(Object.hasOwn(association, 'refreshTokenEncrypted'), false);

  const reviewResponse = await handler.reviews(new Request(`${origin}/api/pro/google-business/reviews`, {
    headers: { origin },
  }));
  assert.equal(reviewResponse.headers.get('cache-control'), 'private, no-store');
  const preview = await reviewResponse.json();
  assert.equal(preview.mocked, true);
  assert.equal(preview.reviews[0].comment.includes('Synthetic'), true);
  assert.deepEqual(D.rows.reviews, [{ id: 'historic', source: 'native', rating: 2, comment: 'keep this review' }]);
  assert.equal(D.writes.includes('reviews'), false);

  actor = { ...actor, id: 'another-user' };
  const denied = await handler.reviews(new Request(`${origin}/api/pro/google-business/reviews`, {
    headers: { origin },
  }));
  assert.equal(denied.status, 403);
  actor = D.rows.users[0];
  const disconnected = await handler.disconnect(new Request(`${origin}/api/pro/google-business/disconnect`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: '{}',
  }));
  assert.equal(disconnected.status, 200);
  assert.equal((await disconnected.json()).status, 'revoked');
  assert.equal(D.rows.google_business_associations[0].status, 'revoked');
  assert.equal(D.rows.google_business_associations[0].refreshTokenEncrypted, undefined);
});

test('live authorization encrypts tokens, rechecks exact location, previews transiently, and revokes explicitly', async () => {
  const D = new MemoryDatabase();
  const currentActor = { ...D.rows.users[0] };
  const calls = [];
  const handler = createGoogleBusinessProfileHandlers({
    getDb: async () => D,
    getSessionUser: async () => currentActor,
    env: productionEnv,
    transaction: async (_database, operation) => operation({}),
    exchange: async ({ code }) => {
      assert.equal(code, 'synthetic-code');
      return {
        identity: { subject: 'business-subject-1', email: 'owner-business@example.com', emailVerified: true },
        accessToken: 'synthetic-access-token',
        refreshToken: 'synthetic-refresh-token',
      };
    },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      if (url === 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=100') {
        return Response.json({ accounts: [{ name: 'accounts/acct', accountName: 'Business Account' }] });
      }
      if (url.startsWith('https://mybusinessbusinessinformation.googleapis.com/')) {
        assert.equal(options.headers.get('Authorization'), 'Bearer synthetic-access-token');
        return Response.json({
          locations: [{
            name: 'accounts/acct/locations/place',
            title: 'Authorized Location',
            metadata: { placeId: 'ChIJsynthetic' },
          }],
        });
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        assert.equal(options.body.get('refresh_token'), 'synthetic-refresh-token');
        return Response.json({ access_token: 'synthetic-access-token', expires_in: 3600 });
      }
      if (url.startsWith('https://mybusiness.googleapis.com/v4/')) {
        assert.equal(options.headers.get('Authorization'), 'Bearer synthetic-access-token');
        return Response.json({
          reviews: [{
            reviewId: 'business-review-1',
            reviewer: { displayName: 'Synthetic Reviewer' },
            starRating: 'FIVE',
            comment: 'Synthetic, transient review text.',
          }],
        });
      }
      if (url === 'https://oauth2.googleapis.com/revoke') return new Response(null, { status: 200 });
      assert.fail('Unexpected provider request');
    },
  });
  const origin = productionEnv.APP_ORIGIN;
  const start = await handler.start(new Request(`${origin}/api/auth/google/business/start`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: '{}',
  }));
  assert.equal(start.status, 200);
  const startBody = await start.json();
  const authorization = new URL(startBody.authorizationUrl);
  assert.equal(authorization.searchParams.get('scope').includes('business.manage'), true);
  const state = authorization.searchParams.get('state');
  const cookie = start.headers.get('set-cookie');
  const binding = cookie.match(/__Host-pl_google_state=([^;]+)/)[1];
  const callback = await handler.callback(new Request(
    `${origin}/api/auth/google/business/callback?state=${state}&code=synthetic-code`,
    { headers: { cookie: `__Host-pl_google_state=${binding}` } },
  ));
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get('location'), `${origin}/pro/dashboard?businessProfile=select`);
  const pending = D.rows.google_business_pending[0];
  assert.equal(pending.refreshTokenEncrypted.includes('synthetic-refresh-token'), false);
  assert.equal(pending.refreshTokenEncrypted.includes('synthetic-access-token'), false);
  assert.equal(Object.hasOwn(pending, 'refreshToken'), false);

  const options = await (await handler.locations(new Request(`${origin}/api/pro/google-business/locations`, {
    headers: { origin },
  }))).json();
  const selection = await handler.select(new Request(`${origin}/api/pro/google-business/select`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({
      accountName: options.locations[0].accountName,
      locationName: options.locations[0].locationName,
    }),
  }));
  assert.equal(selection.status, 200);
  const association = D.rows.google_business_associations[0];
  assert.equal(association.status, 'active');
  assert.equal(association.mode, 'live');
  assert.equal(association.refreshTokenEncrypted.includes('synthetic-refresh-token'), false);
  assert.equal(association.refreshTokenEncrypted.includes('synthetic-access-token'), false);
  assert.equal(Object.hasOwn(association, 'accessToken'), false);

  const reviewResponse = await handler.reviews(new Request(`${origin}/api/pro/google-business/reviews`, {
    headers: { origin },
  }));
  assert.equal(reviewResponse.headers.get('cache-control'), 'private, no-store');
  const reviewData = await reviewResponse.json();
  assert.equal(reviewData.reviews[0].comment, 'Synthetic, transient review text.');
  assert.equal(reviewData.mapsUrl, 'https://www.google.com/maps/search/?api=1&query_place_id=ChIJsynthetic');
  assert.deepEqual(D.rows.reviews, [{ id: 'historic', source: 'native', rating: 2, comment: 'keep this review' }]);
  assert.equal(D.writes.includes('reviews'), false);
  const disconnected = await handler.disconnect(new Request(`${origin}/api/pro/google-business/disconnect`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: '{}',
  }));
  assert.equal(disconnected.status, 200);
  assert.equal((await disconnected.json()).status, 'revoked');
  assert.equal(association.status, 'revoked');
  assert.equal(association.refreshTokenEncrypted, undefined);
  assert.equal(calls.some((call) => call.url === 'https://oauth2.googleapis.com/revoke'), true);
});

test('Business Profile location refresh rejects a forged or stale selection before association writes', async () => {
  const D = new MemoryDatabase();
  const context = { userRecordId: D.rows.users[0]._id, profileId: 'profile-1' };
  const encrypted = encryptGoogleRefreshToken('synthetic-refresh-token', context, productionEnv);
  D.collection('google_business_pending').rows.push({
    _id: 'profile-1',
    pendingId: 'pending-1',
    userId: 'pro-user-1',
    ...context,
    profileRecordId: 'profile-record-1',
    expectedRevision: 'profile-revision-1',
    googleSubject: 'subject',
    googleEmail: 'business@example.com',
    mode: 'live',
    mocked: false,
    status: 'pending',
    locations: [{
      accountName: 'accounts/acct',
      accountTitle: 'Account',
      locationName: 'accounts/acct/locations/place',
      locationTitle: 'Location',
      placeId: 'ChIJold',
      mocked: false,
    }],
    ...encrypted,
    expiresAt: new Date(Date.now() + 60000),
  });
  const handler = createGoogleBusinessProfileHandlers({
    getDb: async () => D,
    getSessionUser: async () => D.rows.users[0],
    env: productionEnv,
    transaction: async (_database, operation) => operation({}),
    fetchImpl: async (url) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        return Response.json({ access_token: 'synthetic-access-token', expires_in: 3600 });
      }
      if (url.includes('accountmanagement.googleapis.com')) {
        return Response.json({ accounts: [{ name: 'accounts/acct', accountName: 'Account' }] });
      }
      return Response.json({
        locations: [{
          name: 'accounts/acct/locations/place',
          title: 'Location',
          metadata: { placeId: 'ChIJchanged' },
        }],
      });
    },
  });
  const origin = productionEnv.APP_ORIGIN;
  const result = await handler.select(new Request(`${origin}/api/pro/google-business/select`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({
      accountName: 'accounts/acct',
      locationName: 'accounts/acct/locations/place',
    }),
  }));
  assert.equal(result.status, 409);
  assert.equal((await result.json()).error, 'GOOGLE_BUSINESS_LOCATION_INVALID');
  assert.equal(D.rows.google_business_associations?.length || 0, 0);
});
