import test from 'node:test';
import assert from 'node:assert/strict';
import { MongoClient, ObjectId } from 'mongodb';
import { STAGING_COLLECTION_SPECS } from '../lib/staging-schema.mjs';
import { DEFAULT_PAGES, POLICY_FIELDS, policyView } from '../lib/legal-policies.mjs';
import { createGoogleState, consumeGoogleState } from '../lib/google-oauth-state.mjs';
import { createGoogleBusinessProfileHandlers } from '../lib/google-business-profile-handlers.mjs';

const uri = 'mongodb://127.0.0.1:27097/?replicaSet=pl_places_disposable';
const env = {
  APP_ENV: 'isolated',
  NODE_ENV: 'test',
  CONFIRM_ISOLATED_STAGING: 'true',
  GOOGLE_BUSINESS_MODE: 'mock',
  GOOGLE_BUSINESS_ENABLED: 'true',
  GOOGLE_BUSINESS_LIVE_APPROVED: 'false',
};
const targetCollections = [
  'google_auth_identities',
  'google_oauth_states',
  'google_oauth_start_limits',
  'google_business_associations',
  'google_business_pending',
  'users',
  'pro_profiles',
  'cms_pages',
  'reviews',
  'credits_transactions',
];

async function provisionAdditive(D) {
  for (const name of targetCollections) {
    const spec = STAGING_COLLECTION_SPECS[name];
    try {
      await D.createCollection(name, {
        validator: spec.validator,
        validationLevel: 'strict',
        validationAction: 'error',
      });
    } catch (error) {
      if (error?.code !== 48) throw error;
    }
    for (const index of spec.indexes) {
      await D.collection(name).createIndex(index.key, index.options);
    }
  }
}

async function withTransaction(client, operation, { failBeforeCommit = false } = {}) {
  const session = client.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await operation(session);
      if (failBeforeCommit) throw new Error('synthetic interrupted write');
      return result;
    }, {
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
      readPreference: 'primary',
    });
    return result;
  } finally {
    await session.endSession();
  }
}

test('disposable MongoDB preserves accounts and records through additive recovery and Business Profile lifecycle', {
  timeout: 60_000,
}, async () => {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });
  await client.connect();
  let databaseName;
  try {
    const partial = client.db(`policy_staging_google_business_${process.pid}_${Date.now()}`);
    databaseName = partial.databaseName;
    const associationsSpec = STAGING_COLLECTION_SPECS.google_business_associations;
    await partial.createCollection('google_business_associations', {
      validator: associationsSpec.validator,
      validationLevel: 'strict',
      validationAction: 'error',
    });
    for (const index of associationsSpec.indexes) {
      await partial.collection('google_business_associations').createIndex(index.key, index.options);
    }
    await partial.collection('google_business_associations').insertOne({
      _id: 'preserved-profile',
      userId: 'preserved-user',
      status: 'revoked',
      mode: 'mock',
      mocked: true,
      linkedAt: new Date(),
      associationExpiresAt: new Date(Date.now() - 1000),
      revokedAt: new Date(),
    });
    await provisionAdditive(partial);
    await provisionAdditive(partial);
    assert.equal(await partial.collection('google_business_associations').countDocuments({ _id: 'preserved-profile' }), 1);

    const userId = 'disposable-pro-user';
    const userRecordId = new ObjectId();
    const profileId = 'disposable-profile';
    const profileRecordId = new ObjectId();
    const acceptedAt = new Date();
    const policies = Object.entries(DEFAULT_PAGES)
      .filter(([slug]) => POLICY_FIELDS[slug])
      .map(([slug, row]) => ({ slug, ...row }));
    const user = {
      _id: userRecordId,
      id: userId,
      email: 'synthetic-pro@example.invalid',
      role: 'pro',
      status: 'active',
      tokenVersion: 1,
      verifiedEmail: true,
      verifiedEmailAt: acceptedAt,
      verifiedEmailDestination: 'synthetic-pro@example.invalid',
    };
    for (const policy of policies) {
      user[POLICY_FIELDS[policy.slug]] = { at: acceptedAt, version: policyView(policy.slug, policy).version };
    }
    const profile = {
      _id: profileRecordId,
      id: profileId,
      userId,
      revision: 'synthetic-revision-1',
    };
    await partial.collection('users').insertOne(user);
    await partial.collection('pro_profiles').insertOne(profile);
    await partial.collection('cms_pages').insertMany(policies);
    const historicReview = { _id: 'historical-review', source: 'native', rating: 4, comment: 'preserve' };
    const financialRecord = { _id: 'historical-credit', proId: profileId, amount: 17, type: 'purchase' };
    await partial.collection('reviews').insertOne(historicReview);
    await partial.collection('credits_transactions').insertOne(financialRecord);
    const businessIdentity = {
      _id: 'external-google-identity',
      issuer: 'https://accounts.google.com',
      subject: 'existing-login-identity',
      userId,
      userRecordId,
      accountTokenVersion: 1,
      status: 'linked',
      revokedAt: null,
      linkedAt: new Date(),
    };
    await partial.collection('google_auth_identities').insertOne(businessIdentity);
    await assert.rejects(partial.collection('google_auth_identities').insertOne({
      ...businessIdentity,
      _id: 'duplicate-login-identity',
      subject: 'another-subject',
    }), (error) => error.code === 11000);

    const actor = { ...user };
    const origin = 'http://localhost:5000';
    const handler = (failBeforeCommit = false) => createGoogleBusinessProfileHandlers({
      getDb: async () => partial,
      getSessionUser: async () => actor,
      env,
      transaction: (D, operation) => withTransaction(client, operation, { failBeforeCommit }),
    });
    const activeHandler = handler();
    const start = await activeHandler.start(new Request(`${origin}/api/auth/google/business/start`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: '{}',
    }));
    assert.equal(start.status, 200);
    const pending = await partial.collection('google_business_pending').findOne({ _id: profileId });
    assert.equal(pending.status, 'pending');

    const optionResponse = await activeHandler.locations(new Request(`${origin}/api/pro/google-business/locations`, {
      headers: { origin },
    }));
    const options = await optionResponse.json();
    assert.equal(optionResponse.status, 200);
    const body = {
      accountName: options.locations[0].accountName,
      locationName: options.locations[0].locationName,
    };
    const interrupted = await handler(true).select(new Request(`${origin}/api/pro/google-business/select`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }));
    assert.equal(interrupted.status, 503);
    assert.equal(await partial.collection('google_business_associations').countDocuments({ _id: profileId }), 0);
    assert.equal(await partial.collection('google_business_pending').countDocuments({ _id: profileId, status: 'pending' }), 1);
    assert.deepEqual(await partial.collection('reviews').findOne({ _id: historicReview._id }), historicReview);
    assert.deepEqual(await partial.collection('credits_transactions').findOne({ _id: financialRecord._id }), financialRecord);
    assert.equal(await partial.collection('users').countDocuments({ _id: userRecordId }), 1);

    const selected = await activeHandler.select(new Request(`${origin}/api/pro/google-business/select`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }));
    assert.equal(selected.status, 200);
    const association = await partial.collection('google_business_associations').findOne({ _id: profileId });
    assert.equal(association.status, 'active');
    assert.equal(association.mocked, true);
    assert.equal(await partial.collection('google_business_pending').countDocuments({ _id: profileId }), 0);
    assert.equal((await activeHandler.status(new Request(`${origin}/api/pro/google-business/status`, {
      headers: { origin },
    }))).status, 200);

    const disconnect = await activeHandler.disconnect(new Request(`${origin}/api/pro/google-business/disconnect`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: '{}',
    }));
    assert.equal(disconnect.status, 200);
    assert.equal((await partial.collection('google_business_associations').findOne({ _id: profileId })).status, 'revoked');
    assert.deepEqual(await partial.collection('reviews').findOne({ _id: historicReview._id }), historicReview);
    assert.deepEqual(await partial.collection('credits_transactions').findOne({ _id: financialRecord._id }), financialRecord);

    const secondUser = {
      ...user,
      _id: new ObjectId(),
      id: 'second-disposable-pro',
      email: 'second-pro@example.invalid',
      verifiedEmailDestination: 'second-pro@example.invalid',
    };
    const secondProfile = {
      _id: new ObjectId(),
      id: 'second-disposable-profile',
      userId: secondUser.id,
      revision: 'second-revision-1',
    };
    await partial.collection('users').insertOne(secondUser);
    await partial.collection('pro_profiles').insertOne(secondProfile);
    const secondHandler = createGoogleBusinessProfileHandlers({
      getDb: async () => partial,
      getSessionUser: async () => secondUser,
      env,
      transaction: (D, operation) => withTransaction(client, operation),
    });
    const secondStart = await secondHandler.start(new Request(`${origin}/api/auth/google/business/start`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: '{}',
    }));
    assert.equal(secondStart.status, 200);
    const secondLocations = await (await secondHandler.locations(new Request(
      `${origin}/api/pro/google-business/locations`, { headers: { origin } },
    ))).json();
    const concurrentBody = JSON.stringify({
      accountName: secondLocations.locations[0].accountName,
      locationName: secondLocations.locations[0].locationName,
    });
    const concurrentRequests = await Promise.all([
      secondHandler.select(new Request(`${origin}/api/pro/google-business/select`, {
        method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: concurrentBody,
      })),
      secondHandler.select(new Request(`${origin}/api/pro/google-business/select`, {
        method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: concurrentBody,
      })),
    ]);
    assert.equal(concurrentRequests.filter((response) => response.status === 200).length, 1);
    assert.equal(await partial.collection('google_business_associations').countDocuments({
      _id: secondProfile.id, status: 'active',
    }), 1);

    const challenge = await createGoogleState(partial, {
      purpose: 'business',
      role: 'pro',
      actor: user,
      profile,
      placeId: 'synthetic-selection',
      publicDisplayApproved: false,
      expectedRevision: profile.revision,
    });
    const consumed = await consumeGoogleState(partial, {
      state: challenge.state,
      browserBinding: challenge.browserBinding,
      purpose: 'business',
    });
    assert.equal(consumed.userId, userId);
    await assert.rejects(consumeGoogleState(partial, {
      state: challenge.state,
      browserBinding: challenge.browserBinding,
      purpose: 'business',
    }));
  } finally {
    if (databaseName) await client.db(databaseName).dropDatabase();
    await client.close();
  }
});
