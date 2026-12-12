import test from 'node:test';
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { STAGING_COLLECTION_SPECS } from '../lib/staging-schema.mjs';
import {
  markPlacesAttemptStarted, placesUsageDiagnostics, recoverExpiredPlacesReservations,
  reservePlacesUsage, settlePlacesUsage,
} from '../lib/google-places-usage.mjs';
import { fetchPlacesReviews } from '../lib/google-places-provider.mjs';

const uri = 'mongodb://127.0.0.1:27097/?replicaSet=pl_places_disposable';
const env = {
  APP_ENV: 'production', NODE_ENV: 'production',
  GOOGLE_PLACES_MODE: 'live', GOOGLE_PLACES_ENABLED: 'true',
  GOOGLE_PLACES_LIVE_APPROVED: 'true',
  GOOGLE_PLACES_KEY_RESTRICTIONS_CONFIRMED: 'true',
  GOOGLE_PLACES_BUDGET_BOUND_APPROVED: 'true',
  GOOGLE_PLACES_MAX_ATTEMPTS_DAILY: '2',
  GOOGLE_PLACES_MAX_ATTEMPTS_PER_ACCOUNT_DAILY: '2',
  GOOGLE_PLACES_MAX_ATTEMPT_COST_MICROUSD: '10',
  GOOGLE_PLACES_DAILY_BUDGET_MICROUSD: '40',
  GOOGLE_PLACES_ACCOUNT_DAILY_BUDGET_MICROUSD: '40',
  GOOGLE_PLACES_API_KEY: 'synthetic-provider-key',
};

async function connectReplica() {
  const directClient = new MongoClient('mongodb://127.0.0.1:27097/?directConnection=true', {
    serverSelectionTimeoutMS: 5_000,
  });
  await directClient.connect();
  const admin = directClient.db('admin');
  try {
    const hello = await admin.command({ hello: 1 });
    if (hello.setName && hello.setName !== 'pl_places_disposable') throw new Error('Disposable MongoDB replica set name mismatch');
    if (!hello.setName) {
      try {
        await admin.command({ replSetInitiate: { _id: 'pl_places_disposable', members: [{ _id: 0, host: '127.0.0.1:27097' }] } });
      } catch (error) {
        if (error?.code !== 23) throw error;
      }
    }
  } finally {
    await directClient.close();
  }
  const adminClient = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });
  await adminClient.connect();
  const replicaAdmin = adminClient.db('admin');
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      const hello = await replicaAdmin.command({ hello: 1 });
      if (hello.isWritablePrimary) return adminClient;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await adminClient.close();
  throw new Error('Disposable MongoDB replica set did not become primary');
}

async function prepareDatabase(client) {
  const name = `policy_staging_google_places_${process.pid}_${Date.now()}`;
  const D = client.db(name);
  for (const collectionName of ['google_places_usage', 'google_places_reservations']) {
    const spec = STAGING_COLLECTION_SPECS[collectionName];
    await D.createCollection(collectionName, {
      validator: spec.validator, validationLevel: 'strict', validationAction: 'error',
    });
    for (const index of spec.indexes) await D.collection(collectionName).createIndex(index.key, index.options);
  }
  return D;
}

function runner(transactionRunner) {
  return {
    reserve: (D, accountId, options) => reservePlacesUsage(D, accountId, { ...options, transactionRunner }),
    markStarted: (D, reservation) => markPlacesAttemptStarted(D, reservation),
    settle: (D, reservation, options) => settlePlacesUsage(D, reservation, { ...options, transactionRunner }),
  };
}

async function withTransaction(client, operation) {
  const session = client.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await operation(session);
      return result;
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
    return result;
  } finally {
    await session.endSession();
  }
}

test('Places usage reservations enforce global and per-account quotas under concurrency and recover expired reservations', {
  timeout: 60_000,
}, async () => {
  const client = await connectReplica();
  let dbName;
  try {
    const D = await prepareDatabase(client);
    dbName = D.databaseName;
    const transactionRunner = (database, operation) => withTransaction(client, operation);
    const reservationRunner = runner(transactionRunner);
    let calls = 0;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const fetchImpl = async (url, options) => {
      calls += 1;
      assert.equal(url, 'https://places.googleapis.com/v1/places/ChIJfixture');
      assert.equal(options.headers['X-Goog-Api-Key'], env.GOOGLE_PLACES_API_KEY);
      assert.equal(options.headers['X-Goog-FieldMask'].includes('reviews.text'), true);
      if (calls === 1) setTimeout(release, 300);
      await gate;
      return new Response(JSON.stringify({
        id: 'ChIJfixture',
        displayName: { text: 'Synthetic provider fixture' },
        googleMapsUri: 'https://maps.google.com/?q=fixture',
        reviews: [{
          authorAttribution: { displayName: 'Synthetic Reviewer', uri: 'https://maps.google.com/contrib/tester' },
          rating: 5, text: { text: 'Synthetic response; no real review.', languageCode: 'en' },
          relativePublishTimeDescription: 'recently',
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const operations = Array.from({ length: 3 }, () => fetchPlacesReviews('ChIJfixture', {
      accountId: 'account-fixture', env, D, fetchImpl, reservationRunner,
    }));
    const settled = await Promise.allSettled(operations);
    assert.equal(calls, 1);
    assert.equal(settled.filter((entry) => entry.status === 'fulfilled').length, 1);
    const rejected = settled.filter((entry) => entry.status === 'rejected');
    assert.equal(rejected.length, 2);
    for (const entry of rejected) assert.equal(entry.reason.code, 'PLACES_QUOTA_EXHAUSTED');
    const day = new Date().toISOString().slice(0, 10);
    const globalUsage = await D.collection('google_places_usage').findOne({ scope: 'global', day });
    const accountUsage = await D.collection('google_places_usage').findOne({ scope: 'account', day });
    assert.equal(globalUsage.reservedRequests, 0);
    assert.equal(globalUsage.consumedRequests, 1);
    assert.equal(globalUsage.reservedMicroUsd, 0);
    assert.equal(globalUsage.spentMicroUsd, 10);
    assert.equal(accountUsage.consumedRequests, 1);
    assert.equal(accountUsage.spentMicroUsd, 10);
    assert.equal((await D.collection('google_places_reservations').countDocuments({ status: 'settled' })), 1);

    const now = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const expired = await reservePlacesUsage(D, 'account-fixture', {
      env, now: new Date(now.getTime() - 120_000), transactionRunner,
    });
    await D.collection('google_places_reservations').updateOne(
      { _id: expired.id }, { $set: { leaseUntil: new Date(now.getTime() - 1000) } },
    );
    assert.equal(await recoverExpiredPlacesReservations(D, { now, transactionRunner }), 1);
    const recovered = await D.collection('google_places_reservations').findOne({ _id: expired.id });
    assert.equal(recovered.status, 'expired_recovered');
    assert.equal(recovered.spentRequests, 2);
    assert.equal(recovered.spentMicroUsd, 20);
    const diagnostics = await placesUsageDiagnostics(D, { day: recovered.day });
    assert.equal(diagnostics.recoveredReservations, 1);
    assert.equal(diagnostics.pendingReservations, 0);

    await D.collection('users').insertOne({ _id: 'unchanged-user', id: 'preserve-me' });
    await D.collection('credits_transactions').insertOne({ _id: 'unchanged-credit', amount: 20 });
    await D.collection('reviews').insertOne({ _id: 'unchanged-review', source: 'google', comment: 'historical row' });
    assert.equal(await D.collection('users').countDocuments({ _id: 'unchanged-user' }), 1);
    assert.equal(await D.collection('credits_transactions').countDocuments({ _id: 'unchanged-credit' }), 1);
    assert.equal(await D.collection('reviews').countDocuments({ _id: 'unchanged-review' }), 1);
  } finally {
    if (dbName) await client.db(dbName).dropDatabase();
    await client.close();
  }
});
