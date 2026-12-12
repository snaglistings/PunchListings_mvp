import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import {
  GOOGLE_ISSUER, createOidcChallenge, createGoogleMockCode, exchangeGoogleCode,
  googleAuthorizationUrl, googleOAuthMockEnabled, googleOidcConfig,
  googleRequestMatchesOrigin, verifyGoogleIdToken,
} from '../lib/google-oidc.mjs';
import { GOOGLE_AUTH_INDEXES } from '../lib/google-auth-schema.mjs';
import { googleIdentityKey, resolveLinkedGoogleAccount } from '../lib/google-linked-account.mjs';
import { createGoogleLoginHandlers } from '../lib/google-login-handlers.mjs';
import { createGoogleLinkHandlers } from '../lib/google-link-handlers.mjs';
import { createGoogleUnlinkHandler, unlinkGoogleIdentity } from '../lib/google-unlink.mjs';
import { createGoogleSignupHandlers } from '../lib/google-signup-handlers.mjs';
import { validSessionRecord, validSessionVersion } from '../lib/session-record-binding.mjs';
import { DEFAULT_PAGES, POLICY_SLUGS, policyView } from '../lib/legal-policies.mjs';
import { registrationRecords } from '../lib/google-registration.mjs';
import { createGoogleMockAuthorizationHandler } from '../lib/google-mock-handlers.mjs';

const env = {
  APP_ENV: 'production',
  NODE_ENV: 'production',
  APP_ORIGIN: 'https://punchlistings.example.invalid',
  GOOGLE_OAUTH_MODE: 'live',
  GOOGLE_OAUTH_LIVE_APPROVED: 'true',
  GOOGLE_OAUTH_LOGIN_APPROVED: 'true',
  GOOGLE_OAUTH_STORAGE_QUALIFIED: 'true',
  GOOGLE_OAUTH_CLIENT_ID: 'fixture.apps.googleusercontent.com',
  GOOGLE_OAUTH_CLIENT_SECRET: 'synthetic-secret',
};
const clientId = env.GOOGLE_OAUTH_CLIENT_ID;
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'fixture', alg: 'RS256', use: 'sig' };
const nonce = createOidcChallenge().nonce;
const now = Math.floor(Date.now() / 1000);
const claims = {
  iss: GOOGLE_ISSUER, aud: clientId, sub: 'subject-1',
  email: 'person@example.invalid', email_verified: true,
  nonce, iat: now - 1, exp: now + 300,
};
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function signedToken(patch = {}, headerPatch = {}) {
  const input = `${encode({ alg: 'RS256', kid: 'fixture', ...headerPatch })}.${encode({ ...claims, ...patch })}`;
  return `${input}.${sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`;
}
const identity = {
  issuer: GOOGLE_ISSUER, subject: 'subject-1',
  email: 'person@example.invalid', emailVerified: true,
};

function matches(row, query) {
  return Object.entries(query).every(([key, expected]) => {
    const value = row?.[key];
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      if (Object.hasOwn(expected, '$gt')) return value > expected.$gt;
      if (Object.hasOwn(expected, '$gte') && !(value >= expected.$gte)) return false;
      if (Object.hasOwn(expected, '$lt') && !(value < expected.$lt)) return false;
      if (Object.hasOwn(expected, '$type')) return Number.isSafeInteger(value);
      if (Object.hasOwn(expected, '$in')) return expected.$in.includes(value);
      if (Object.hasOwn(expected, '$regex')) return new RegExp(expected.$regex, expected.$options).test(value);
    }
    return value === expected;
  });
}

class MemoryDatabase {
  constructor(rows = {}) {
    this.sequence = 0;
    this.rows = {
      users: [], client_profiles: [], pro_profiles: [],
      google_auth_identities: [], google_oauth_states: [],
      google_oauth_start_limits: [], ...rows,
    };
  }
  collection(name) {
    const rows = this.rows[name] || (this.rows[name] = []);
    return {
      listIndexes: () => ({
        toArray: async () => name === 'google_oauth_states'
          ? [{ name: '_id_', key: { _id: 1 } }, ...GOOGLE_AUTH_INDEXES[name]]
          : name === 'google_oauth_start_limits'
            ? [{ name: '_id_', key: { _id: 1 } }, ...GOOGLE_AUTH_INDEXES[name]]
            : name === 'google_auth_identities'
              ? [{ name: '_id_', key: { _id: 1 } }, ...GOOGLE_AUTH_INDEXES[name]]
              : name === 'users'
                ? [{ name: '_id_', key: { _id: 1 } }, { name: 'email_unique', key: { email: 1 }, unique: true }]
                : ['client_profiles', 'pro_profiles'].includes(name)
                  ? [{ name: '_id_', key: { _id: 1 } }, { name: 'user_unique', key: { userId: 1 }, unique: true }]
                  : [{ name: '_id_', key: { _id: 1 } }],
      }),
      find: (query) => ({
        limit: (count) => ({ toArray: async () => rows.filter((row) => matches(row, query)).slice(0, count) }),
        toArray: async () => rows.filter((row) => matches(row, query)),
      }),
      findOne: async (query) => rows.find((row) => matches(row, query)) || null,
      insertOne: async (row) => {
        if (rows.some((existing) => row._id != null && existing._id === row._id ||
            (name === 'google_auth_identities' && existing.userId === row.userId))) {
          throw Object.assign(new Error('duplicate'), { code: 11000 });
        }
        const insertedId = row._id ?? `record-${++this.sequence}`;
        rows.push({ ...row, _id: insertedId });
        return { insertedId };
      },
      findOneAndDelete: async (query) => {
        const index = rows.findIndex((row) => matches(row, query));
        return index < 0 ? null : rows.splice(index, 1)[0];
      },
      updateOne: async (query, update, options = {}) => {
        let row = rows.find((item) => matches(item, query));
        if (!row && options.upsert) {
          row = { _id: query._id, ...(update.$setOnInsert || {}) };
          rows.push(row);
          return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
        }
        if (!row) return { matchedCount: 0, modifiedCount: 0 };
        if (update.$inc) for (const [key, value] of Object.entries(update.$inc)) row[key] += value;
        if (update.$set) Object.assign(row, update.$set);
        return { matchedCount: 1, modifiedCount: 1 };
      },
    };
  }
}

function linkedFixture() {
  const user = {
    _id: 'user-document-1', id: 'user-1', email: identity.email,
    role: 'client', status: 'active', tokenVersion: 0,
  };
  const link = {
    _id: googleIdentityKey(identity), issuer: identity.issuer, subject: identity.subject,
    userId: user.id, userRecordId: user._id, accountTokenVersion: 0,
    status: 'linked', revokedAt: null,
  };
  const D = new MemoryDatabase({
    users: [user], google_auth_identities: [link],
    client_profiles: [{ id: 'profile-1', userId: user.id }],
  });
  return { D, user, link };
}

test('Google OAuth stays disabled outside explicitly approved production', () => {
  assert.equal(googleOidcConfig({ ...env, APP_ENV: 'staging' }), null);
  assert.equal(googleOidcConfig({ ...env, GOOGLE_OAUTH_MODE: 'mock' }), null);
  assert.equal(googleOidcConfig({ ...env, GOOGLE_OAUTH_LIVE_APPROVED: 'false' }), null);
  assert.throws(() => googleOidcConfig({ ...env, APP_ORIGIN: 'http://example.invalid' }));
  const config = googleOidcConfig(env);
  const url = new URL(googleAuthorizationUrl(config, createOidcChallenge()));
  assert.equal(url.origin, GOOGLE_ISSUER);
  assert.equal(url.searchParams.get('scope'), 'openid email profile');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('redirect_uri'), `${env.APP_ORIGIN}/api/auth/google/callback`);
  assert.equal(url.href.includes(env.GOOGLE_OAUTH_CLIENT_SECRET), false);
});

test('isolated mock OAuth uses a browser-bound local redirect and never claims verified email', async () => {
  const mockEnv = {
    APP_ENV: 'isolated',
    NODE_ENV: 'development',
    APP_ORIGIN: 'http://127.0.0.1:5001',
    CONFIRM_ISOLATED_STAGING: 'true',
    GOOGLE_OAUTH_MODE: 'mock',
    GOOGLE_OAUTH_MOCK_ENABLED: 'true',
    GOOGLE_OAUTH_LIVE_APPROVED: 'false',
  };
  assert.equal(googleOAuthMockEnabled(mockEnv, 'login'), true);
  assert.equal(googleOAuthMockEnabled({ ...mockEnv, APP_ENV: 'production' }, 'login'), false);
  assert.equal(googleOAuthMockEnabled({ ...mockEnv, GOOGLE_OAUTH_CLIENT_SECRET: 'unexpected' }, 'login'), false);
  assert.equal(googleOidcConfig({ ...mockEnv, APP_ORIGIN: 'http://example.invalid' }, 'login'), null);

  const stateValue = 'A'.repeat(43);
  const browserBinding = 'B'.repeat(43);
  const D = new MemoryDatabase({
    google_oauth_states: [{
      _id: createHash('sha256').update(stateValue).digest('hex'),
      purpose: 'signup',
      role: 'client',
      input: { role: 'client' },
      browserHash: createHash('sha256').update(browserBinding).digest('hex'),
      expiresAt: new Date(Date.now() + 60_000),
    }],
  });
  const authorize = createGoogleMockAuthorizationHandler({ getDb: async () => D, env: mockEnv });
  const denied = await authorize(new Request(
    `http://127.0.0.1:5001/api/auth/google/mock/authorize?purpose=signup&state=${stateValue}`,
  ));
  assert.equal(denied.status, 503, 'the local provider requires the state browser binding');

  const response = await authorize(new Request(
    `http://127.0.0.1:5001/api/auth/google/mock/authorize?purpose=signup&state=${stateValue}`,
    { headers: { cookie: `__Host-pl_google_state=${browserBinding}` } },
  ));
  assert.equal(response.status, 303);
  const callback = new URL(response.headers.get('location'));
  assert.equal(callback.pathname, '/api/auth/google/signup/callback');
  assert.equal(callback.searchParams.get('state'), stateValue);
  const mockedIdentity = await exchangeGoogleCode({
    env: mockEnv,
    purpose: 'signup',
    code: callback.searchParams.get('code'),
    nonce: 'unused',
    verifier: 'unused',
    fetchImpl: async () => { throw new Error('mock OAuth must not make network requests'); },
  });
  assert.equal(mockedIdentity.mocked, true);
  assert.equal(mockedIdentity.emailVerified, true, 'the synthetic provider claim is marked as test-only');
  assert.match(mockedIdentity.email, /^google-mock-[a-f0-9]+@example\.invalid$/);

  const agreements = Object.fromEntries(POLICY_SLUGS.map((slug) => [slug, 'a'.repeat(64)]));
  const records = registrationRecords({
    role: 'client', agreements, name: 'Synthetic Browser Client',
  }, mockedIdentity, { passwordHash: '$2b$12$synthetic-fixture' });
  assert.equal(records.user.verifiedEmail, false, 'mocked OAuth must not become product email verification evidence');

  const existingIdentity = {
    issuer: GOOGLE_ISSUER, subject: 'mock-existing-subject',
    email: 'existing-client@example.invalid', emailVerified: true, mocked: true,
  };
  const existingUser = {
    _id: 'existing-user-record', id: 'existing-user',
    email: existingIdentity.email, role: 'client', status: 'active', tokenVersion: 1,
  };
  const loginState = 'C'.repeat(43);
  const loginBinding = 'D'.repeat(43);
  const loginDb = new MemoryDatabase({
    google_oauth_states: [{
      _id: createHash('sha256').update(loginState).digest('hex'),
      purpose: 'login', role: 'client',
      browserHash: createHash('sha256').update(loginBinding).digest('hex'),
      expiresAt: new Date(Date.now() + 60_000),
    }],
    users: [existingUser],
    google_auth_identities: [{
      _id: googleIdentityKey(existingIdentity), issuer: existingIdentity.issuer,
      subject: existingIdentity.subject, userId: existingUser.id,
      userRecordId: existingUser._id, accountTokenVersion: 0,
      status: 'linked', revokedAt: null, mocked: true, mode: 'mock',
    }],
  });
  const loginResponse = await createGoogleMockAuthorizationHandler({
    getDb: async () => loginDb, env: mockEnv,
  })(new Request(
    `http://127.0.0.1:5001/api/auth/google/mock/authorize?purpose=login&state=${loginState}`,
    { headers: { cookie: `__Host-pl_google_state=${loginBinding}` } },
  ));
  assert.equal(loginResponse.status, 303);
  assert.equal(new URL(loginResponse.headers.get('location')).searchParams.has('error'), false);

  const linkedUser = {
    _id: 'mock-user-record', id: 'mock-user', email: mockedIdentity.email,
    role: 'client', status: 'active', tokenVersion: 0,
  };
  const linkedIdentity = {
    _id: googleIdentityKey(mockedIdentity), issuer: mockedIdentity.issuer,
    subject: mockedIdentity.subject, userId: linkedUser.id,
    userRecordId: linkedUser._id, accountTokenVersion: 0,
    status: 'linked', revokedAt: null, mocked: true, mode: 'mock',
  };
  const linkedDb = new MemoryDatabase({
    users: [linkedUser],
    google_auth_identities: [linkedIdentity],
    client_profiles: [{ id: 'mock-profile', userId: linkedUser.id }],
  });
  await assert.rejects(resolveLinkedGoogleAccount(linkedDb, mockedIdentity, 'client'));
  assert.equal(
    await resolveLinkedGoogleAccount(linkedDb, mockedIdentity, 'client', { allowMock: true }),
    linkedUser,
  );
});

test('Google callback origin validation uses the externally forwarded host', () => {
  const request = new Request('http://localhost:5000/api/auth/google/callback', {
    headers: {
      host: 'app.example.invalid',
      'x-forwarded-host': 'app.example.invalid',
      'x-forwarded-proto': 'https',
    },
  });
  assert.equal(googleRequestMatchesOrigin(request, 'https://app.example.invalid'), true);
  assert.equal(googleRequestMatchesOrigin(request, 'https://other.example.invalid'), false);
  assert.equal(googleRequestMatchesOrigin(new Request(request.url), 'https://app.example.invalid'), false);
});

test('OIDC accepts only a valid RSA signature, audience, nonce, issuer, and verified email', () => {
  const options = { keys: [jwk], clientId, nonce, now };
  assert.deepEqual(verifyGoogleIdToken(signedToken(), options), identity);
  assert.deepEqual(
    verifyGoogleIdToken(signedToken({ iss: 'accounts.google.com' }), options),
    identity,
  );
  for (const patch of [
    { iss: 'https://attacker.example.invalid' }, { aud: 'other-client' },
    { azp: 'other-client' }, { nonce: createOidcChallenge().nonce },
    { exp: now }, { iat: now - 601 }, { email_verified: false }, { sub: '' },
  ]) assert.throws(() => verifyGoogleIdToken(signedToken(patch), options));
  for (const header of [
    { alg: 'none' }, { kid: 'unknown' }, { jku: 'https://attacker.invalid/keys' },
    { crit: ['fixture'] },
  ]) assert.throws(() => verifyGoogleIdToken(signedToken({}, header), options));
  assert.throws(() => verifyGoogleIdToken(signedToken(), { ...options, keys: [jwk, jwk] }));
});

test('OIDC code exchange uses only fixed Google endpoints and discards provider tokens', async () => {
  const calls = [];
  const verifier = createOidcChallenge().verifier;
  const result = await exchangeGoogleCode({
    env, code: 'synthetic-code', nonce, verifier,
    fetchImpl: async (url, options) => {
      calls.push(url);
      assert.equal(options.redirect, 'error');
      if (calls.length === 1) {
        assert.equal(options.body.get('code_verifier'), verifier);
        return Response.json({ id_token: signedToken(), access_token: 'discarded' });
      }
      return Response.json({ keys: [jwk] });
    },
  });
  assert.deepEqual(result, identity);
  assert.deepEqual(calls, [
    'https://oauth2.googleapis.com/token',
    'https://www.googleapis.com/oauth2/v3/certs',
  ]);
  await assert.rejects(exchangeGoogleCode({
    env: { ...env, GOOGLE_OAUTH_LIVE_APPROVED: 'false' },
    code: 'synthetic-code', nonce, verifier,
    fetchImpl: () => assert.fail('provider call must remain disabled'),
  }));
});

test('login callback consumes state once, binds the browser, and never auto-links by email', async () => {
  const { D, user } = linkedFixture();
  let exchanges = 0;
  let cookieIssues = 0;
  const handler = createGoogleLoginHandlers({
    getDb: async () => D,
    getSessionUser: async () => null,
    issueCookies: async () => {
      cookieIssues += 1;
      return ['access=fixture; HttpOnly', 'refresh=fixture; HttpOnly'];
    },
    exchange: async () => { exchanges += 1; return identity; },
    env,
  });
  const start = await handler.start(new Request(`${env.APP_ORIGIN}/api/auth/google/start`, {
    method: 'POST',
    headers: { origin: env.APP_ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ role: 'client', redirect: '/client/projects' }),
  }));
  assert.equal(start.status, 200);
  const authorizationUrl = new URL((await start.json()).authorizationUrl);
  const state = authorizationUrl.searchParams.get('state');
  const cookie = start.headers.get('set-cookie').split(';')[0];
  const callback = () => handler.callback(new Request(
    `${env.APP_ORIGIN}/api/auth/google/callback?state=${state}&code=synthetic-code`,
    { headers: { cookie } },
  ));
  const response = await callback();
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'),
    `${env.APP_ORIGIN}/auth/google/complete?role=client&next=%2Fclient%2Fprojects`);
  assert.equal(exchanges, 1);
  assert.equal(cookieIssues, 1);
  assert.equal(await resolveLinkedGoogleAccount(D, identity, 'client'), user);

  const replay = await callback();
  assert.equal(replay.headers.get('location'), `${env.APP_ORIGIN}/login?google=unavailable`);
  assert.equal(exchanges, 1);
  assert.equal(cookieIssues, 1);
});

test('Google sign-in start rejects cross-origin requests and disabled routes skip the database', async () => {
  const handler = createGoogleLoginHandlers({
    getDb: async () => assert.fail('disabled provider must not touch the database'),
    getSessionUser: async () => null,
    issueCookies: async () => [],
    env: { ...env, GOOGLE_OAUTH_LOGIN_APPROVED: 'false' },
  });
  assert.equal((await handler.start(new Request(env.APP_ORIGIN))).status, 503);
  assert.equal((await handler.callback(new Request(env.APP_ORIGIN))).status, 503);

  const active = createGoogleLoginHandlers({
    getDb: async () => new MemoryDatabase(),
    getSessionUser: async () => null,
    issueCookies: async () => [],
    env,
  });
  const response = await active.start(new Request(`${env.APP_ORIGIN}/api/auth/google/start`, {
    method: 'POST',
    headers: { origin: 'https://attacker.invalid', 'content-type': 'application/json' },
    body: JSON.stringify({ role: 'client' }),
  }));
  assert.equal(response.status, 403);
});

test('linked identities reject suspended accounts, duplicate identities, and role changes', async () => {
  const { D, user } = linkedFixture();
  assert.equal(await resolveLinkedGoogleAccount(D, identity, 'client'), user);
  for (const replacement of [
    { ...user, status: 'suspended' },
    { ...user, role: 'pro' },
    { ...user, tokenVersion: -1 },
  ]) {
    D.rows.users[0] = replacement;
    await assert.rejects(resolveLinkedGoogleAccount(D, identity, 'client'));
  }
  D.rows.users[0] = user;
  D.rows.google_auth_identities.push({ ...D.rows.google_auth_identities[0], _id: 'duplicate' });
  await assert.rejects(resolveLinkedGoogleAccount(D, identity, 'client'));
  await assert.rejects(resolveLinkedGoogleAccount(D, { ...identity, subject: 'other' }, 'client'));
  await assert.rejects(resolveLinkedGoogleAccount(D, identity, 'admin'));
});

test('session bindings prevent a federated token from following a replaced account record', () => {
  const user = { _id: 'record-a', id: 'user-a', role: 'client', tokenVersion: 7 };
  const payload = { sub: user.id, tv: 7, record: 'string:record-a' };
  assert.equal(validSessionRecord(payload, user), true);
  assert.equal(validSessionVersion(payload, user), true);
  assert.equal(validSessionRecord(payload, { ...user, _id: 'record-b' }), false);
  assert.equal(validSessionVersion(payload, { ...user, tokenVersion: 8 }), false);
  assert.equal(validSessionRecord({ sub: user.id }, user), true);
});

test('Google registration cannot elevate roles and records Google email proof separately', () => {
  const agreements = Object.fromEntries(POLICY_SLUGS.map((slug) => [slug, 'a'.repeat(64)]));
  const input = { role: 'pro', agreements, name: 'Fixture Professional', zip: '30303' };
  const records = registrationRecords(input, identity, {
    passwordHash: '$2b$10$synthetic-hash',
    location: { lat: 33.75, lng: -84.39 },
    now: new Date('2026-01-01T00:00:00.000Z'),
    userId: 'user-a', profileId: 'profile-a',
  });
  assert.equal(records.user.verifiedEmail, true);
  assert.equal(records.user.verifiedEmailDestination, identity.email);
  assert.equal(records.profile.verifiedEmail, true);
  assert.equal(records.profile.credits, 20);
  assert.throws(() => registrationRecords(
    { ...input, role: 'admin' }, identity,
    { passwordHash: '$2b$10$synthetic-hash', location: { lat: 1, lng: 1 } },
  ));
});

test('Google signup enforces current consent and creates the user only once', async () => {
  const D = new MemoryDatabase({
    cms_pages: [], policy_versions: [], google_registration_referrals: [],
    credits_transactions: [],
  });
  const agreements = Object.fromEntries(POLICY_SLUGS.map((slug) =>
    [slug, policyView(slug, DEFAULT_PAGES[slug]).version]));
  const session = { inTransaction: () => true };
  let exchanged = 0;
  let issued = 0;
  const signupEnv = {
    ...env, GOOGLE_OAUTH_SIGNUP_APPROVED: 'true',
    GOOGLE_OAUTH_REGISTRATION_QUALIFIED: 'true',
  };
  const handler = createGoogleSignupHandlers({
    getDb: async () => D,
    getSessionUser: async () => null,
    hashPassword: async () => '$2b$10$synthetic-hash',
    transaction: async (_db, operation) => operation(session),
    locationForZip: () => ({ lat: 33.75, lng: -84.39 }),
    redeemReferral: async () => {},
    issueCookies: async () => {
      issued += 1;
      return ['access=fixture; HttpOnly', 'refresh=fixture; HttpOnly'];
    },
    exchange: async () => { exchanged += 1; return identity; },
    env: signupEnv,
  });
  const body = {
    role: 'client', agreements, name: 'Google Client',
    phone: '', businessName: '', zip: '', referralCode: '',
    redirect: '/client/projects',
  };
  const start = await handler.start(new Request(`${env.APP_ORIGIN}/api/auth/google/signup/start`, {
    method: 'POST',
    headers: { origin: env.APP_ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));
  assert.equal(start.status, 200);
  const authorizationUrl = new URL((await start.json()).authorizationUrl);
  assert.equal(authorizationUrl.searchParams.get('redirect_uri'),
    `${env.APP_ORIGIN}/api/auth/google/signup/callback`);
  const state = authorizationUrl.searchParams.get('state');
  const cookie = start.headers.get('set-cookie').split(';')[0];
  const callback = () => handler.callback(new Request(
    `${env.APP_ORIGIN}/api/auth/google/signup/callback?state=${state}&code=synthetic`,
    { headers: { cookie } },
  ));
  const complete = await callback();
  assert.equal(complete.headers.get('location'),
    `${env.APP_ORIGIN}/auth/google/complete?role=client&next=%2Fclient%2Fprojects`);
  assert.equal(D.rows.users.length, 1);
  assert.equal(D.rows.client_profiles.length, 1);
  assert.equal(D.rows.google_auth_identities.length, 1);
  assert.equal(D.rows.users[0].acceptedTos.version, agreements.terms);
  assert.equal(exchanged, 1);
  assert.equal(issued, 1);
  assert.equal((await callback()).headers.get('location'),
    `${env.APP_ORIGIN}/auth/google/signup/result`);
  assert.equal(D.rows.users.length, 1);
  assert.equal(exchanged, 1);
});

test('Google account linking requires a verified password session and unlink revokes every session', async () => {
  const account = {
    _id: 'client-record', id: 'client-account',
    email: identity.email, role: 'client', status: 'active',
    tokenVersion: 4, verifiedEmail: true, password: '$2b$10$fixture-hash',
  };
  const D = new MemoryDatabase({
    users: [account], client_profiles: [{ id: 'client-profile', userId: account.id }],
    google_auth_identities: [],
  });
  const linkEnv = { ...env, GOOGLE_OAUTH_LINK_APPROVED: 'true' };
  const link = createGoogleLinkHandlers({
    getDb: async () => D,
    getSessionUser: async () => account,
    comparePassword: async (password) => password === 'current-password',
    transaction: async (_db, operation) => operation({ inTransaction: () => true }),
    exchange: async () => identity,
    env: linkEnv,
  });
  const start = await link.start(new Request(`${env.APP_ORIGIN}/api/auth/google/link/start`, {
    method: 'POST',
    headers: { origin: env.APP_ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'current-password' }),
  }));
  assert.equal(start.status, 200);
  const authorizationUrl = new URL((await start.json()).authorizationUrl);
  assert.equal(authorizationUrl.searchParams.get('redirect_uri'),
    `${env.APP_ORIGIN}/api/auth/google/link/callback`);
  const callbackRequest = () => new Request(
    `${env.APP_ORIGIN}/api/auth/google/link/callback?state=${authorizationUrl.searchParams.get('state')}&code=synthetic`,
    { headers: { cookie: start.headers.get('set-cookie').split(';')[0] } },
  );
  assert.equal((await link.callback(callbackRequest()).then((response) => response.headers.get('location'))),
    `${env.APP_ORIGIN}/client/dashboard?google=linked`);
  assert.equal(D.rows.google_auth_identities[0].status, 'linked');
  assert.equal((await link.callback(callbackRequest()).then((response) => response.headers.get('location'))),
    `${env.APP_ORIGIN}/auth/google/link/result`);

  const unlink = createGoogleUnlinkHandler({
    getDb: async () => D,
    getSessionUser: async () => account,
    comparePassword: async (password) => password === 'current-password',
    transaction: async (_db, operation) => operation({ inTransaction: () => true }),
    clearCookies: () => ['access=; HttpOnly', 'refresh=; HttpOnly'],
    env: { ...env, GOOGLE_OAUTH_UNLINK_APPROVED: 'true' },
  });
  const response = await unlink(new Request(`${env.APP_ORIGIN}/api/auth/google/unlink`, {
    method: 'POST',
    headers: { origin: env.APP_ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'current-password' }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, signInRequired: true });
  assert.equal(D.rows.users[0].tokenVersion, 5);
  assert.equal(D.rows.google_auth_identities[0].status, 'revoked');
  await assert.rejects(unlinkGoogleIdentity(D, null, {
    actor: account, password: 'current-password', comparePassword: async () => true,
  }));
});
