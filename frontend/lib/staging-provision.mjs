import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { databaseConfig, verifyIdentity, verifyReadiness, expectedManifestHash } from './database-config.mjs';
import {
  PRESERVED_NON_PROVISIONED_COLLECTIONS,
  STAGING_COLLECTION_NAMES,
  STAGING_COLLECTION_SPECS,
  STAGING_PROVISIONING_ID,
  STAGING_READINESS_CLAIM_ID,
  STAGING_READINESS_VERSION,
} from './staging-schema.mjs';
import { buildStagingFixtures, hashFixtureDocument, verifyStagingFixtureReconciliation } from './staging-fixtures.mjs';

const STAGING_HOST = 'pl-staging-01.ygcv3mk.mongodb.net';
const STAGING_DATABASE = 'punchlistings_staging';
const STAGING_USER = 'pl_staging_app';
const STAGING_INSTANCE = 'pl-staging-01-v1';
const LEASE_MS = 60_000;
const PROVIDER_KEYS = [
  'RESEND_API_KEY', 'STRIPE_API_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
  'TWILIO_AUTH_TOKEN', 'TWILIO_ACCOUNT_SID', 'OPENAI_API_KEY', 'GROQ_API_KEY',
  'GOOGLE_AI_API_KEY', 'GOOGLE_PLACES_API_KEY', 'EMERGENT_LLM_KEY',
  'LANDING_MEDIA_BUCKET_ID', 'NEXT_PUBLIC_STRIPE_PK', 'VAPID_PRIVATE_KEY',
];

const stable = (value) => {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
};

const digest = (value) => createHash('sha256').update(stable(value)).digest('hex');
const conflict = (message) => Object.assign(new Error(message), { name: 'ProvisioningConflictError' });
const isDuplicateKey = (error) => error?.code === 11000;
const nowDate = (clock) => new Date(clock());

function expectedTarget(env) {
  const config = databaseConfig(env);
  if (env.CONFIRM_SYNTHETIC_PROVISION !== 'true') {
    throw new Error('Explicit synthetic provisioning confirmation required');
  }
  const providerKeysPresent = PROVIDER_KEYS.filter((key) => Boolean(env[key]));
  if (providerKeysPresent.length || env.STRIPE_ENABLE_CASHAPP === '1' ||
      env.TWILIO_MODE !== 'mock' || env.SMS_LIVE_APPROVED !== 'false') {
    throw new Error('Staging provider safety guard refused provisioning');
  }
  if (config.mode === 'staging') {
    // The expanded plan is not yet connected to both managed runtime guards.
    // Keep actual Atlas initialization unavailable on this cumulative candidate.
    throw new Error('Cumulative managed provisioning is blocked pending runtime qualification');
  }
  if (config.mode === 'isolated' && env.GITHUB_ACTIONS === 'true' &&
      /^policy_staging_[A-Za-z0-9_]+$/.test(config.name)) {
    return config;
  }
  throw new Error('Synthetic provisioning target refused');
}

export function provisionConfig(env = process.env) {
  return expectedTarget(env);
}

export function readBackupAcceptanceEvidence(env = process.env) {
  const config = databaseConfig(env);
  if (config.mode !== 'staging') return { required: false, digest: null, recordId: null };
  const file = env.STAGING_BACKUP_ACCEPTANCE_FILE;
  if (!file) throw new Error('Independent original-backup acceptance evidence is not recorded');
  let record;
  try {
    record = JSON.parse(readFileSync(resolve(file), 'utf8'));
  } catch {
    throw new Error('Backup acceptance evidence file is missing or unreadable');
  }
  const required = {
    schemaVersion: 1,
    recordType: 'original-database-backup-acceptance',
    status: 'accepted',
    sourceWorkspace: 'PunchListings',
    sourceDatabase: 'punchlistings',
  };
  if (Object.entries(required).some(([key, value]) => record?.[key] !== value) ||
      typeof record.recordId !== 'string' || !record.recordId.trim() ||
      typeof record.backupArtifactReference !== 'string' || !record.backupArtifactReference.trim() ||
      typeof record.restoreVerificationReference !== 'string' || !record.restoreVerificationReference.trim() ||
      typeof record.independentVerifier !== 'string' || !record.independentVerifier.trim() ||
      !Number.isFinite(Date.parse(record.verifiedAt))) {
    throw new Error('Backup acceptance evidence is incomplete or not independently restore-verified');
  }
  return {
    required: true,
    digest: digest(record),
    recordId: record.recordId,
    verifiedAt: new Date(record.verifiedAt).toISOString(),
  };
}

async function assertWriteTarget(D, initialConfig, env, evidence) {
  const current = expectedTarget(env);
  if (current.uri !== initialConfig.uri || current.name !== initialConfig.name ||
      current.mode !== initialConfig.mode || D.databaseName !== current.name) {
    throw new Error('Provisioning target changed during initialization');
  }
  if (current.mode === 'staging') {
    await verifyIdentity(D, current);
    const currentEvidence = readBackupAcceptanceEvidence(env);
    if (currentEvidence.digest !== evidence.digest) {
      throw new Error('Backup acceptance evidence changed during initialization');
    }
  }
}

async function guardedMutation(D, config, env, evidence, mutate) {
  await assertWriteTarget(D, config, env, evidence);
  return mutate();
}

function cursorRows(collection, filter = {}) {
  return collection.find(filter).toArray();
}

function indexOptionsMatch(actual, expected) {
  if((expected.name&&actual.name!==expected.name)||actual.hidden===true)return false;
  const keys = ['unique', 'sparse', 'expireAfterSeconds', 'partialFilterExpression'];
  if (!keys.every((key) => stable(actual[key] ?? null) === stable(expected[key] ?? null))) return false;
  // MongoDB expands a collation with server defaults; compare only the declared fields.
  if (!expected.collation) return !actual.collation;
  return Boolean(actual.collation) &&
    Object.entries(expected.collation).every(([key, value]) => actual.collation[key] === value);
}

function sameIndexKeys(actual, expected) {
  return stable(actual.key) === stable(expected.key);
}

async function listCollectionInfo(D) {
  return D.listCollections({}, { nameOnly: false }).toArray();
}

async function preflight(D, config, fixtures, env, evidence) {
  if (config.mode === 'staging') {
    await verifyIdentity(D, config);
  } else if (D.databaseName !== config.name) {
    throw new Error('Isolated database identity mismatch');
  }
  const infos = await listCollectionInfo(D);
  const names = new Set(infos.map((item) => item.name));
  if (config.mode === 'staging' && !names.has('infrastructure_checks')) {
    throw new Error('Staging identity collection is missing');
  }
  const allowed = new Set([
    'infrastructure_checks',
    ...STAGING_COLLECTION_NAMES,
    ...PRESERVED_NON_PROVISIONED_COLLECTIONS,
  ]);
  const unknown = [...names].filter((name) => !name.startsWith('system.') && !allowed.has(name));
  if (unknown.length) throw conflict('Unexpected database collections; manual review required');

  const infoByName = new Map(infos.map((item) => [item.name, item]));
  for (const name of STAGING_COLLECTION_NAMES) {
    const info = infoByName.get(name);
    if (!info) continue;
    const collection = D.collection(name);
    const foreign = await collection.findOne(
      { provisioningId: { $ne: STAGING_PROVISIONING_ID } },
      { projection: { _id: 1 } },
    );
    if (foreign) throw conflict(`Pre-existing records in ${name}; refusing to modify or mix data`);
    const expectedRows = fixtures.documents[name] || [];
    const expectedById = new Map(expectedRows.map((row) => [row._id, row]));
    for (const stored of await cursorRows(collection, { provisioningId: STAGING_PROVISIONING_ID })) {
      const expected = expectedById.get(stored._id);
      if (!expected || hashFixtureDocument(stored) !== expected.fixtureHash) {
        throw conflict(`Unexpected or modified synthetic fixture in ${name}`);
      }
    }
    const requiredValidator = STAGING_COLLECTION_SPECS[name].validator;
    const existingValidator = info.options?.validator;
    if (existingValidator && stable(existingValidator) !== stable(requiredValidator)) {
      throw conflict(`Existing validator differs for ${name}; manual review required`);
    }
    if (info.options?.validationAction && info.options.validationAction !== 'error') {
      throw conflict(`Existing validation action differs for ${name}`);
    }
    if (existingValidator && (info.options?.validationLevel??'strict') !== (STAGING_COLLECTION_SPECS[name].validationLevel??'moderate')) {
      throw conflict(`Existing validation level differs for ${name}`);
    }
    const indexes = await collection.listIndexes().toArray();
    for (const required of STAGING_COLLECTION_SPECS[name].indexes) {
      const sameKeys = indexes.filter((index) => sameIndexKeys(index, required));
      if (sameKeys.some((index) => !indexOptionsMatch(index, required.options))) {
        throw conflict(`Existing index options conflict for ${name}`);
      }
    }
  }
  if (config.mode === 'staging') {
    await assertWriteTarget(D, config, env, evidence);
  }
  return { names, infoByName };
}

async function claimProvisioning(D, config, env, evidence, fixtures, manifestHash, clock) {
  const collection = D.collection('infrastructure_checks');
  const instance = config.instance || 'ci-disposable';
  const previous = await collection.findOne({ _id: STAGING_READINESS_CLAIM_ID });
  if (previous) {
    if (previous.instance !== instance || previous.manifestHash !== manifestHash) {
      throw conflict('Existing provisioning claim does not match this plan');
    }
    if (previous.state === 'completed') return { alreadyCompleted: true, previous };
    const leaseDate = previous.leaseExpiresAt ? new Date(previous.leaseExpiresAt) : new Date(0);
    const now = clock();
    if (previous.state === 'initializing' && leaseDate > now) {
      throw conflict('Provisioning is already running under a live lease');
    }
    if (!['initializing', 'failed'].includes(previous.state)) {
      throw conflict('Existing provisioning claim requires manual review');
    }
    const ownerToken = randomUUID();
    const result = await guardedMutation(D, config, env, evidence, () =>
      collection.updateOne(
        {
          _id: STAGING_READINESS_CLAIM_ID,
          state: previous.state,
          ownerToken: previous.ownerToken ?? null,
          leaseExpiresAt: previous.leaseExpiresAt ?? null,
        },
        {
          $set: {
            state: 'initializing',
            ownerToken,
            leaseExpiresAt: new Date(now.getTime() + LEASE_MS),
            lastRecoveryAt: now,
            updatedAt: now,
            failureClass: null,
          },
        },
      ));
    if (result.matchedCount !== 1) throw conflict('Provisioning claim was acquired by another runner');
    return { ownerToken, recovered: true };
  }

  const ownerToken = randomUUID();
  const now = clock();
  try {
    await guardedMutation(D, config, env, evidence, () =>
      collection.insertOne({
        _id: STAGING_READINESS_CLAIM_ID,
        state: 'initializing',
        instance,
        planVersion: fixtures.version,
        readinessVersion: STAGING_READINESS_VERSION,
        fixtureSet: fixtures.id,
        manifestHash,
        ownerToken,
        completedSteps: [],
        leaseExpiresAt: new Date(now.getTime() + LEASE_MS),
        createdAt: now,
        updatedAt: now,
        backupEvidenceDigest: evidence.digest,
        backupEvidenceRecordId: evidence.recordId,
      }));
  } catch (error) {
    if (isDuplicateKey(error)) throw conflict('Another runner claimed provisioning first');
    throw error;
  }
  return { ownerToken, recovered: false };
}

async function recordStep(D, config, env, evidence, ownerToken, step, clock) {
  const result = await guardedMutation(D, config, env, evidence, () =>
    D.collection('infrastructure_checks').updateOne(
      { _id: STAGING_READINESS_CLAIM_ID, ownerToken, state: 'initializing' },
      {
        $addToSet: { completedSteps: step },
        $set: { updatedAt: nowDate(clock), leaseExpiresAt: new Date(clock().getTime() + LEASE_MS) },
      },
    ));
  if (result.matchedCount !== 1) throw conflict('Provisioning lease was lost');
}

async function ensureCollectionsAndValidators(D, config, env, evidence, existing, ownerToken, clock) {
  for (const name of STAGING_COLLECTION_NAMES) {
    const spec = STAGING_COLLECTION_SPECS[name];
    const info = existing.infoByName.get(name);
    if (!info) {
      await guardedMutation(D, config, env, evidence, () =>
        D.createCollection(name, {
          validator: spec.validator,
          validationLevel: spec.validationLevel??'moderate',
          validationAction: 'error',
        }));
    } else if (!info.options?.validator) {
      await guardedMutation(D, config, env, evidence, () =>
        D.command({
          collMod: name,
          validator: spec.validator,
          validationLevel: spec.validationLevel??'moderate',
          validationAction: 'error',
        }));
    }
    await recordStep(D, config, env, evidence, ownerToken, `collection:${name}`, clock);
  }
}

async function ensureIndexes(D, config, env, evidence, ownerToken, clock) {
  for (const name of STAGING_COLLECTION_NAMES) {
    const collection = D.collection(name);
    const indexes = await collection.listIndexes().toArray();
    for (const required of STAGING_COLLECTION_SPECS[name].indexes) {
      const sameKeys = indexes.filter((index) => sameIndexKeys(index, required));
      if (sameKeys.some((index) => indexOptionsMatch(index, required.options))) continue;
      await guardedMutation(D, config, env, evidence, () => collection.createIndex(required.key, required.options));
    }
    await recordStep(D, config, env, evidence, ownerToken, `indexes:${name}`, clock);
  }
}

async function writeFixtures(D, config, env, evidence, fixtures, ownerToken, clock, onStep) {
  for (const name of Object.keys(fixtures.documents).sort()) {
    const rows = fixtures.documents[name];
    if (rows.length) {
      const operations = rows.map((row) => ({
        updateOne: {
          filter: { _id: row._id, provisioningId: STAGING_PROVISIONING_ID },
          update: { $setOnInsert: row },
          upsert: true,
        },
      }));
      await guardedMutation(D, config, env, evidence, () =>
        D.collection(name).bulkWrite(operations, { ordered: true }));
    }
    await recordStep(D, config, env, evidence, ownerToken, `fixtures:${name}`, clock);
    if (onStep) await onStep(`fixtures:${name}`);
  }
}

async function verifyProvisionedState(D, config, env, evidence, fixtures, manifestHash) {
  await assertWriteTarget(D, config, env, evidence);
  const infoByName = new Map((await listCollectionInfo(D)).map((item) => [item.name, item]));
  const names = new Set(infoByName.keys());
  for (const name of STAGING_COLLECTION_NAMES) {
    if (!names.has(name)) throw new Error(`Required collection missing: ${name}`);
    const info = infoByName.get(name);
    if (stable(info.options?.validator) !== stable(STAGING_COLLECTION_SPECS[name].validator) || (info.options?.validationLevel??'strict') !== (STAGING_COLLECTION_SPECS[name].validationLevel??'moderate') || (info.options?.validationAction??'error') !== 'error') {
      throw new Error(`Required collection validator missing: ${name}`);
    }
    const collection = D.collection(name);
    const indexes = await collection.listIndexes().toArray();
    for (const required of STAGING_COLLECTION_SPECS[name].indexes) {
      if (!indexes.some((index) => sameIndexKeys(index, required) && indexOptionsMatch(index, required.options))) {
        throw new Error(`Required index missing or incompatible: ${name}`);
      }
    }
    const actualRows = await cursorRows(collection, { provisioningId: STAGING_PROVISIONING_ID });
    const expectedRows = fixtures.documents[name] || [];
    if (actualRows.length !== expectedRows.length) throw new Error(`Synthetic fixture count differs: ${name}`);
    const expectedHashes = new Map(expectedRows.map((row) => [row._id, row.fixtureHash]));
    for (const row of actualRows) {
      if (expectedHashes.get(row._id) !== hashFixtureDocument(row)) {
        throw new Error(`Synthetic fixture relationship or value mismatch: ${name}`);
      }
    }
  }
  const settings = await D.collection('settings').find({ id: 'global' }).limit(2).toArray();
  if (settings.length !== 1 || settings[0].provisioningId !== STAGING_PROVISIONING_ID) {
    throw new Error('Exactly one synthetic global settings document is required');
  }
  verifyStagingFixtureReconciliation(fixtures);
  await verifyReadiness(D, config);
  const claim = await D.collection('infrastructure_checks').findOne({ _id: STAGING_READINESS_CLAIM_ID });
  if (claim?.state !== 'completed' || claim?.instance !== (config.instance || 'ci-disposable') ||
      claim?.readinessVersion !== STAGING_READINESS_VERSION || claim?.manifestHash !== manifestHash) {
    throw new Error('Provisioning completion claim does not match the verified plan');
  }
  return { collectionCount: STAGING_COLLECTION_NAMES.length, fixtureCounts: Object.fromEntries(Object.entries(fixtures.documents).map(([name, rows]) => [name, rows.length])) };
}

export async function provisionSynthetic(D, env = process.env, options = {}) {
  const config = expectedTarget(env);
  const evidence = readBackupAcceptanceEvidence(env);
  const fixtures = buildStagingFixtures();
  verifyStagingFixtureReconciliation(fixtures);
  const manifestHash = expectedManifestHash(config,fixtures);
  const clock = options.clock || (() => new Date());
  const existing = await preflight(D, config, fixtures, env, evidence);
  const currentClaim = await D.collection('infrastructure_checks').findOne({ _id: STAGING_READINESS_CLAIM_ID });
  if (currentClaim?.state === 'completed') {
    if (currentClaim.manifestHash !== manifestHash) throw conflict('Completed provision does not match this plan');
    const verified = await verifyProvisionedState(D, config, env, evidence, fixtures, manifestHash);
    return { status: 'already-completed', ...verified };
  }

  const claimed = await claimProvisioning(D, config, env, evidence, fixtures, manifestHash, clock);
  if (claimed.alreadyCompleted) {
    const verified = await verifyProvisionedState(D, config, env, evidence, fixtures, manifestHash);
    return { status: 'already-completed', ...verified };
  }
  const ownerToken = claimed.ownerToken;

  try {
    await ensureCollectionsAndValidators(D, config, env, evidence, existing, ownerToken, clock);
    await ensureIndexes(D, config, env, evidence, ownerToken, clock);
    await writeFixtures(D, config, env, evidence, fixtures, ownerToken, clock, options.onStep);
    const preComplete = await verifyProvisionedStateWithoutCompletedClaim(D, config, env, evidence, fixtures);
    await guardedMutation(D, config, env, evidence, () =>
      D.collection('infrastructure_checks').updateOne(
        { _id: STAGING_READINESS_CLAIM_ID, ownerToken, state: 'initializing' },
        {
          $set: {
            state: 'completed',
            ownerToken: null,
            completedAt: nowDate(clock),
            leaseExpiresAt: new Date(0),
            fixtureCounts: preComplete.fixtureCounts,
          },
        },
      ));
    const verified = await verifyProvisionedState(D, config, env, evidence, fixtures, manifestHash);
    return { status: claimed.recovered ? 'recovered-and-completed' : 'completed', ...verified };
  } catch (error) {
    try {
      await guardedMutation(D, config, env, evidence, () =>
        D.collection('infrastructure_checks').updateOne(
          { _id: STAGING_READINESS_CLAIM_ID, ownerToken, state: 'initializing' },
          {
            $set: {
              state: 'failed',
              ownerToken: null,
              failureClass: error?.name || 'ProvisioningError',
              failedAt: nowDate(clock),
              leaseExpiresAt: new Date(0),
              updatedAt: nowDate(clock),
            },
          },
        ));
    } catch {
      // If target verification fails, leave the claim untouched for manual review.
    }
    throw error;
  }
}

async function verifyProvisionedStateWithoutCompletedClaim(D, config, env, evidence, fixtures) {
  await assertWriteTarget(D, config, env, evidence);
  const infoByName = new Map((await listCollectionInfo(D)).map((item) => [item.name, item]));
  for (const name of STAGING_COLLECTION_NAMES) {
    const info = infoByName.get(name);
    if (!info || stable(info.options?.validator) !== stable(STAGING_COLLECTION_SPECS[name].validator) || (info.options?.validationLevel??'strict') !== (STAGING_COLLECTION_SPECS[name].validationLevel??'moderate') || (info.options?.validationAction??'error') !== 'error') {
      throw new Error(`Required collection validator missing: ${name}`);
    }
    const indexes = await D.collection(name).listIndexes().toArray();
    for (const required of STAGING_COLLECTION_SPECS[name].indexes) {
      if (!indexes.some((index) => sameIndexKeys(index, required) && indexOptionsMatch(index, required.options))) {
        throw new Error(`Required index missing or incompatible: ${name}`);
      }
    }
    const actualRows = await cursorRows(D.collection(name), { provisioningId: STAGING_PROVISIONING_ID });
    const expectedRows = fixtures.documents[name] || [];
    if (actualRows.length !== expectedRows.length) throw new Error(`Synthetic fixture count differs: ${name}`);
    const expectedHashes = new Map(expectedRows.map((row) => [row._id, row.fixtureHash]));
    if (actualRows.some((row) => expectedHashes.get(row._id) !== hashFixtureDocument(row))) {
      throw new Error(`Synthetic fixture relationship or value mismatch: ${name}`);
    }
  }
  verifyStagingFixtureReconciliation(fixtures);
  return {
    fixtureCounts: Object.fromEntries(Object.entries(fixtures.documents).map(([name, rows]) => [name, rows.length])),
  };
}
