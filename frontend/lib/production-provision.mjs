import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  databaseConfig,
  expectedProductionManifestHash,
  PRODUCTION_READINESS_CLAIM_ID,
  PRODUCTION_READINESS_VERSION,
  verifyIdentity,
  verifyReadiness,
} from './database-config.mjs';
import { STAGING_COLLECTION_SPECS } from './staging-schema.mjs';

export { PRODUCTION_READINESS_CLAIM_ID, PRODUCTION_READINESS_VERSION };
export const PRODUCTION_DATABASE = 'punchlistings_prod';
export const PRODUCTION_DEFAULT_USER = 'pl_prod_app';
const LEASE_MS = 60_000;

const stable = (value) => {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
};

const isDuplicateKey = (err) => err?.code === 11000;
const isNamespaceExists = (err) => err?.code === 48 || /already exists/i.test(err?.message || '');

export const productionManifestHash = expectedProductionManifestHash;

export function readProductionBackupAcceptance(env = process.env) {
  const file = env.PRODUCTION_BACKUP_ACCEPTANCE_FILE;
  if (!file) throw new Error('Independent production backup acceptance evidence is required');
  let record;
  try {
    record = JSON.parse(readFileSync(resolve(file), 'utf8'));
  } catch {
    throw new Error('Production backup acceptance evidence file is missing or unreadable');
  }
  const required = {
    schemaVersion: 1,
    recordType: 'original-database-backup-acceptance',
    status: 'accepted',
    sourceDatabase: 'punchlistings',
  };
  for (const [key, expected] of Object.entries(required)) {
    if (record?.[key] !== expected) {
      throw new Error(`Invalid production backup acceptance field: ${key}`);
    }
  }
  if (typeof record.recordId !== 'string' || !record.recordId.trim()) {
    throw new Error('Production backup acceptance recordId is required');
  }
  if (typeof record.acceptedBy !== 'string' || !record.acceptedBy.trim()) {
    throw new Error('Production backup acceptance acceptedBy is required');
  }
  return {
    recordId: record.recordId.trim(),
    acceptedBy: record.acceptedBy.trim(),
    digest: createHash('sha256').update(stable(record)).digest('hex'),
  };
}

export function productionProvisionConfig(env = process.env) {
  if (env.CONFIRM_PRODUCTION_PROVISION !== 'true') {
    throw new Error('Explicit CONFIRM_PRODUCTION_PROVISION=true confirmation required');
  }
  const config = databaseConfig(env);
  if (config.mode === 'production') {
    if (config.name !== PRODUCTION_DATABASE) {
      throw new Error('Production provisioning target database must be punchlistings_prod');
    }
    const manifestHash = productionManifestHash(config);
    if (env.DB_EXPECTED_MANIFEST_HASH !== manifestHash) {
      throw new Error('Expected production manifest hash must match this release');
    }
    const expectedUser = (env.PRODUCTION_DATABASE_USER || PRODUCTION_DEFAULT_USER).trim();
    if (!/^[a-z0-9_.-]{3,64}$/i.test(expectedUser)) {
      throw new Error('Invalid least-privilege production database user');
    }
    const actualUser = decodeURIComponent(new URL(config.uri).username);
    if (actualUser !== expectedUser) {
      throw new Error('Production provisioning requires least-privilege database user');
    }
    const backup = readProductionBackupAcceptance(env);
    return { ...config, expectedManifestHash: manifestHash, leastPrivilegeUser: expectedUser, backup };
  }
  if (
    config.mode === 'isolated' &&
    env.CONFIRM_ISOLATED_PRODUCTION_TEST === 'true' &&
    /^policy_staging_prod_provision_[A-Za-z0-9_]+$/.test(config.name)
  ) {
    const backup = readProductionBackupAcceptance(env);
    return { ...config, leastPrivilegeUser: 'isolated_test_user', backup };
  }
  throw new Error('Production provisioning refused non-production target');
}

async function acquireProvisionClaim(D, config, manifestHash, clock = () => Date.now()) {
  const checks = D.collection('infrastructure_checks');
  const now = new Date(clock());
  const leaseId = randomUUID();
  const leaseExpiresAt = new Date(clock() + LEASE_MS);

  const existing = await checks.findOne({ _id: PRODUCTION_READINESS_CLAIM_ID });
  if (existing) {
    if (existing.state === 'completed') {
      if (existing.manifestHash === manifestHash && existing.readinessVersion === PRODUCTION_READINESS_VERSION) {
        return { alreadyCompleted: true, claim: existing };
      }
      throw new Error('Existing completed production provisioning claim does not match target manifest');
    }
    if (existing.state === 'in_progress') {
      if (existing.leaseExpiresAt instanceof Date && existing.leaseExpiresAt > now) {
        throw new Error('Another production provisioning run holds an active lease');
      }
      // Recover expired interrupted claim atomically
      const res = await checks.updateOne(
        { _id: PRODUCTION_READINESS_CLAIM_ID, state: 'in_progress', leaseId: existing.leaseId },
        {
          $set: {
            leaseId,
            leaseExpiresAt,
            manifestHash,
            recoveredFromLeaseId: existing.leaseId,
            updatedAt: now,
          },
          $inc: { attempts: 1 },
        }
      );
      if (res.matchedCount !== 1) {
        throw new Error('Concurrent production provisioning recovery conflict');
      }
      return { alreadyCompleted: false, recovered: true, leaseId };
    }
    throw new Error('Unexpected production provisioning claim state');
  }

  try {
    await checks.insertOne({
      _id: PRODUCTION_READINESS_CLAIM_ID,
      state: 'in_progress',
      planVersion: 1,
      readinessVersion: PRODUCTION_READINESS_VERSION,
      database: config.name,
      instance: config.instance || null,
      manifestHash,
      backupRecordId: config.backup.recordId,
      backupDigest: config.backup.digest,
      leaseId,
      leaseExpiresAt,
      attempts: 1,
      createdAt: now,
      updatedAt: now,
    });
  } catch (err) {
    if (isDuplicateKey(err)) throw new Error('Concurrent production provisioning claim conflict');
    throw err;
  }
  return { alreadyCompleted: false, recovered: false, leaseId };
}

/**
 * Non-destructive guarded production provisioning & schema/index migration.
 * Never drops collections or deletes existing customer/financial documents.
 */
export async function provisionProductionDatabase(D, env = process.env, { clock = () => Date.now() } = {}) {
  const config = productionProvisionConfig(env);
  if (config.mode === 'production') {
    const identity = D.collection('infrastructure_checks');
    const current = await identity.findOne({ _id: 'environment' });
    if (!current) {
      try {
        await identity.insertOne({
          _id: 'environment',
          environment: 'production',
          database: config.name,
          instance: config.instance,
          initializedAt: new Date(clock()),
        });
      } catch (err) {
        if (!isDuplicateKey(err)) throw err;
      }
    }
  }
  await verifyIdentity(D, config);
  const manifestHash = config.expectedManifestHash || productionManifestHash(config);

  const claim = await acquireProvisionClaim(D, config, manifestHash, clock);
  if (claim.alreadyCompleted) {
    await verifyReadiness(D, config);
    return { status: 'already-completed', manifestHash, collectionsEnsured: 0, indexesEnsured: 0 };
  }

  const existingNames = new Set((await D.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  let collectionsEnsured = 0;
  let indexesEnsured = 0;

  for (const [name, spec] of Object.entries(STAGING_COLLECTION_SPECS)) {
    if (!existingNames.has(name)) {
      try {
        await D.createCollection(name, spec.validator ? { validator: spec.validator, validationLevel: 'moderate' } : {});
        collectionsEnsured++;
      } catch (err) {
        if (!isNamespaceExists(err)) throw err;
      }
    }
    const coll = D.collection(name);
    for (const idx of spec.indexes || []) {
      const { key, options = {} } = idx;
      await coll.createIndex(key, options);
      indexesEnsured++;
    }
  }

  // Non-destructive global settings bootstrap: preserve business fields, reject conflicting
  // environment markers, and set only the production-readiness metadata.
  const now = new Date(clock());
  const settings = D.collection('settings');
  const currentGlobal = await settings.findOne({ id: 'global' });
  if (
    currentGlobal &&
    ((currentGlobal.synthetic !== undefined && currentGlobal.synthetic !== false) ||
      (currentGlobal.environment !== undefined && currentGlobal.environment !== 'production') ||
      (currentGlobal.provisioningVersion !== undefined &&
        currentGlobal.provisioningVersion !== PRODUCTION_READINESS_VERSION))
  ) {
    throw new Error('Existing global settings conflict with production provisioning');
  }
  await settings.updateOne(
    { id: 'global' },
    {
      $set: {
        synthetic: false,
        environment: 'production',
        provisioningVersion: PRODUCTION_READINESS_VERSION,
        updatedAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  );

  // Verify readiness before finalizing claim
  await verifyReadiness(D, config, { allowProvisioning: true });

  const done = await D.collection('infrastructure_checks').updateOne(
    { _id: PRODUCTION_READINESS_CLAIM_ID, state: 'in_progress', leaseId: claim.leaseId },
    {
      $set: {
        state: 'completed',
        completedAt: new Date(clock()),
        updatedAt: new Date(clock()),
      },
      $unset: { leaseExpiresAt: 1 },
    }
  );
  if (done.matchedCount !== 1) {
    throw new Error('Failed to finalize production provisioning claim');
  }
  await verifyReadiness(D, config);

  return {
    status: claim.recovered ? 'recovered-and-completed' : 'completed',
    manifestHash,
    collectionsEnsured,
    indexesEnsured,
  };
}
