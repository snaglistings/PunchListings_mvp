// Opt-in real replica-set coverage. This test never reads the app DB configuration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { GOOGLE_AUTH_INDEXES } from '../lib/google-auth-schema.mjs';
import { createGoogleLoginState, consumeGoogleLoginState, reserveOAuthCallback } from '../lib/google-oauth-state.mjs';
import { registerGoogleAccount } from '../lib/google-registration.mjs';
import { POLICY_SLUGS, policyView } from '../lib/legal-policies.mjs';
import { GOOGLE_ISSUER } from '../lib/google-oidc.mjs';

const uri = 'mongodb://127.0.0.1:27097/?directConnection=true&replicaSet=pl_places_disposable';
const enabled = process.env.GOOGLE_AUTH_DISPOSABLE_MONGO === 'true';

test('disposable Mongo replica set atomically consumes state and rolls back registration', {
  skip: enabled ? false : 'explicit dedicated disposable replica set required',
}, async () => {
  assert.equal(process.env.GOOGLE_AUTH_TEST_MONGO_URI, uri);
  for (const key of [
    'MONGO_URL', 'DB_NAME', 'JWT_SECRET', 'GOOGLE_OAUTH_CLIENT_SECRET',
    'GOOGLE_BUSINESS_CLIENT_SECRET', 'GOOGLE_PLACES_API_KEY', 'GROQ_API_KEY',
    'STRIPE_API_KEY', 'STRIPE_SECRET_KEY', 'RESEND_API_KEY', 'TWILIO_AUTH_TOKEN',
  ]) assert.equal(Boolean(process.env[key]), false, `${key} must not be inherited`);

  const { MongoClient } = await import('mongodb');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 3000, connectTimeoutMS: 3000 });
  const databaseName = `google_auth_disposable_${randomUUID().replaceAll('-', '')}`;
  const D = client.db(databaseName);
  let ownsDatabase = false;
  try {
    await client.connect();
    const hello = await client.db('admin').command({ hello: 1 });
    assert.equal(hello.setName, 'pl_places_disposable');
    assert.equal(hello.isWritablePrimary, true);
    assert.ok(hello.hosts?.includes('127.0.0.1:27097'));
    assert.equal((await D.listCollections().toArray()).length, 0);

    for (const name of [
      'google_oauth_states', 'google_oauth_start_limits', 'google_auth_identities',
      'google_registration_referrals', 'users', 'pro_profiles', 'client_profiles',
      'policy_versions', 'cms_pages', 'credits_transactions',
    ]) await D.createCollection(name);
    ownsDatabase = true;
    for (const [collection, indexes] of Object.entries(GOOGLE_AUTH_INDEXES)) {
      for (const { key, ...options } of indexes) {
        await D.collection(collection).createIndex(key, options);
      }
    }
    await D.collection('users').createIndex({ email: 1 }, { unique: true });
    await D.collection('pro_profiles').createIndex({ userId: 1 }, { unique: true });
    await D.collection('client_profiles').createIndex({ userId: 1 }, { unique: true });

    const challenge = await createGoogleLoginState(D, { role: 'client' });
    const consumptions = await Promise.allSettled(Array.from({ length: 20 }, () =>
      consumeGoogleLoginState(D, {
        state: challenge.state, browserBinding: challenge.browserBinding,
      })));
    assert.equal(consumptions.filter((result) => result.status === 'fulfilled').length, 1);
    const quotas = await Promise.all(Array.from({ length: 40 }, () =>
      reserveOAuthCallback(D, Date.now())));
    assert.equal(quotas.filter(Boolean).length, 30);

    const input = {
      role: 'pro',
      name: 'Synthetic Professional',
      referralCode: 'PRO-ABCDE',
      agreements: Object.fromEntries(POLICY_SLUGS.map((slug) => [slug, policyView(slug).version])),
    };
    const identity = {
      issuer: GOOGLE_ISSUER,
      subject: 'disposable-subject',
      email: 'fixture@example.invalid',
      emailVerified: true,
    };
    const args = {
      input, identity, passwordHash: '$2b$10$synthetic-only',
      location: { lat: 33.75, lng: -84.39 },
    };
    const transaction = async (operation) => {
      const session = client.startSession();
      try {
        return await session.withTransaction(() => operation(session), {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
          readPreference: 'primary',
        });
      } finally {
        await session.endSession();
      }
    };
    await assert.rejects(transaction(async (session) => {
      await registerGoogleAccount(D, session, args);
      throw new Error('injected rollback');
    }), /injected rollback/);
    for (const collection of [
      'users', 'pro_profiles', 'google_auth_identities',
      'google_registration_referrals', 'policy_versions', 'credits_transactions',
    ]) assert.equal(await D.collection(collection).countDocuments(), 0);

    const competing = await Promise.allSettled([
      transaction((session) => registerGoogleAccount(D, session, args)),
      transaction((session) => registerGoogleAccount(D, session, args)),
    ]);
    assert.equal(competing.filter((result) => result.status === 'fulfilled').length, 1);
    for (const collection of [
      'users', 'pro_profiles', 'google_auth_identities',
      'google_registration_referrals', 'credits_transactions',
    ]) assert.equal(await D.collection(collection).countDocuments(), 1);
    assert.equal((await D.collection('pro_profiles').findOne()).credits, 20);
    assert.equal((await D.collection('google_registration_referrals').findOne()).status, 'pending');
  } finally {
    try {
      if (ownsDatabase) await D.dropDatabase();
    } finally {
      await client.close();
    }
  }
});
