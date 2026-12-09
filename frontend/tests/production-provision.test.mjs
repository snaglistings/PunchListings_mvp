import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PRODUCTION_READINESS_CLAIM_ID,
  productionManifestHash,
  productionProvisionConfig,
  provisionProductionDatabase,
} from '../lib/production-provision.mjs';

async function withBackupFile(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'pl-prod-backup-'));
  const file = join(dir, 'acceptance.json');
  await writeFile(
    file,
    JSON.stringify({
      schemaVersion: 1,
      recordType: 'original-database-backup-acceptance',
      status: 'accepted',
      sourceDatabase: 'punchlistings',
      recordId: 'CFG-BACKUP-001-TEST',
      acceptedBy: 'Micah Rowland',
    })
  );
  try {
    await fn(file);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('productionProvisionConfig enforces exact target, least-privilege user, confirmation, and backup evidence', async () => {
  await withBackupFile(async (backupFile) => {
    const validProdEnv = {
      APP_ENV: 'production',
      NODE_ENV: 'production',
      DB_NAME: 'punchlistings_prod',
      DB_EXPECTED_HOST: 'pl-prod-01.example.mongodb.net',
      DB_INSTANCE_ID: 'pl-prod-01-v1',
      MONGO_URL: 'mongodb+srv://pl_prod_app:secret@pl-prod-01.example.mongodb.net/punchlistings_prod?retryWrites=true&w=majority&tls=true',
      CONFIRM_PRODUCTION_PROVISION: 'true',
      PRODUCTION_BACKUP_ACCEPTANCE_FILE: backupFile,
    };
    validProdEnv.DB_EXPECTED_MANIFEST_HASH = productionManifestHash({
      mode: 'production',
      name: validProdEnv.DB_NAME,
      host: validProdEnv.DB_EXPECTED_HOST,
      instance: validProdEnv.DB_INSTANCE_ID,
    });

    const cfg = productionProvisionConfig(validProdEnv);
    assert.equal(cfg.mode, 'production');
    assert.equal(cfg.name, 'punchlistings_prod');
    assert.equal(cfg.leastPrivilegeUser, 'pl_prod_app');
    assert.equal(cfg.backup.recordId, 'CFG-BACKUP-001-TEST');
    assert.match(productionManifestHash(cfg), /^[a-f0-9]{64}$/);
    assert.equal(cfg.expectedManifestHash, validProdEnv.DB_EXPECTED_MANIFEST_HASH);

    // Missing confirmation refused
    assert.throws(() => productionProvisionConfig({ ...validProdEnv, CONFIRM_PRODUCTION_PROVISION: 'false' }));
    assert.throws(() => productionProvisionConfig({ ...validProdEnv, DB_EXPECTED_MANIFEST_HASH: '0'.repeat(64) }));
    // Admin/non-least-privilege user refused
    assert.throws(() =>
      productionProvisionConfig({
        ...validProdEnv,
        MONGO_URL: validProdEnv.MONGO_URL.replace('pl_prod_app', 'atlasAdmin'),
      })
    );
    // Staging target refused
    assert.throws(() =>
      productionProvisionConfig({
        ...validProdEnv,
        APP_ENV: 'staging',
        DB_NAME: 'punchlistings_staging',
      })
    );
    // Missing backup evidence refused
    assert.throws(() => productionProvisionConfig({ ...validProdEnv, PRODUCTION_BACKUP_ACCEPTANCE_FILE: '' }));
  });
});

test('provisionProductionDatabase is non-destructive, idempotent, and recovers expired interrupted leases', async () => {
  await withBackupFile(async (backupFile) => {
    const dbName = 'policy_staging_prod_provision_unit';
    const env = {
      APP_ENV: 'isolated',
      NODE_ENV: 'test',
      CONFIRM_ISOLATED_STAGING: 'true',
      CONFIRM_ISOLATED_PRODUCTION_TEST: 'true',
      CONFIRM_PRODUCTION_PROVISION: 'true',
      DB_NAME: dbName,
      MONGO_URL: `mongodb://127.0.0.1:42491/${dbName}`,
      TWILIO_MODE: 'mock',
      SMS_LIVE_APPROVED: 'false',
      PRODUCTION_BACKUP_ACCEPTANCE_FILE: backupFile,
    };

    // In-memory Mongo-compatible mock proving non-destructive creation, settings preservation,
    // idempotency, active lease refusal, and expired lease recovery.
    const collections = new Map();
    const ensureColl = (name) => {
      if (!collections.has(name)) collections.set(name, { docs: [], indexes: [] });
      return collections.get(name);
    };
    // Seed an existing customer document to prove provisioning never deletes existing data.
    ensureColl('users').docs.push({ _id: 'existing-user-1', id: 'u1', email: 'preserve@example.invalid' });

    const D = {
      databaseName: dbName,
      async command() {
        return { ok: 1 };
      },
      listCollections() {
        return {
          toArray: async () => [...collections.keys()].map((name) => ({ name })),
        };
      },
      async createCollection(name) {
        ensureColl(name);
      },
      collection(name) {
        const store = ensureColl(name);
        return {
          async findOne(filter) {
            return store.docs.find((d) => Object.entries(filter).every(([k, v]) => d[k] === v)) || null;
          },
          find(filter) {
            const rows = store.docs.filter((d) => Object.entries(filter).every(([k, v]) => d[k] === v));
            return { limit: (n) => ({ toArray: async () => rows.slice(0, n) }) };
          },
          async insertOne(doc) {
            if (store.docs.some((d) => d._id === doc._id)) {
              const e = new Error('dup');
              e.code = 11000;
              throw e;
            }
            store.docs.push(structuredClone(doc));
            return { insertedId: doc._id };
          },
          async updateOne(filter, update, opts = {}) {
            let doc = store.docs.find((d) => Object.entries(filter).every(([k, v]) => d[k] === v));
            if (!doc && opts.upsert) {
              doc = { ...filter, ...(update.$setOnInsert || {}), ...(update.$set || {}) };
              store.docs.push(doc);
              return { matchedCount: 0, upsertedCount: 1 };
            }
            if (!doc) return { matchedCount: 0, modifiedCount: 0 };
            for (const [k, v] of Object.entries(update.$set || {})) doc[k] = v;
            for (const [k, v] of Object.entries(update.$inc || {})) doc[k] = (doc[k] || 0) + v;
            for (const k of Object.keys(update.$unset || {})) delete doc[k];
            return { matchedCount: 1, modifiedCount: 1 };
          },
          async createIndex(key, options = {}) {
            store.indexes.push({ key, ...options });
            return 'ok';
          },
          listIndexes() {
            return { toArray: async () => store.indexes };
          },
        };
      },
    };

    let t = Date.parse('2026-12-09T00:00:00Z');
    const first = await provisionProductionDatabase(D, env, { clock: () => t });
    assert.equal(first.status, 'completed');
    assert.ok(first.collectionsEnsured > 50);
    assert.ok(first.indexesEnsured > 100);
    // Existing customer record untouched
    assert.equal(collections.get('users').docs.length, 1);
    assert.equal(collections.get('users').docs[0].email, 'preserve@example.invalid');
    // Global settings created non-synthetically
    assert.equal(collections.get('settings').docs.length, 1);
    assert.equal(collections.get('settings').docs[0].synthetic, false);

    // Second run is strictly idempotent
    const second = await provisionProductionDatabase(D, env, { clock: () => t + 1000 });
    assert.equal(second.status, 'already-completed');
    assert.equal(second.collectionsEnsured, 0);

    // Simulate interrupted in_progress run: active lease refuses concurrent run; expired lease recovers cleanly
    const claim = collections.get('infrastructure_checks').docs.find((d) => d._id === PRODUCTION_READINESS_CLAIM_ID);
    claim.state = 'in_progress';
    claim.leaseId = 'interrupted-lease';
    claim.leaseExpiresAt = new Date(t + 60_000);
    await assert.rejects(() => provisionProductionDatabase(D, env, { clock: () => t + 10_000 }), /active lease/);

    const recovered = await provisionProductionDatabase(D, env, { clock: () => t + 120_000 });
    assert.equal(recovered.status, 'recovered-and-completed');
    assert.equal(claim.state, 'completed');
    assert.equal(claim.recoveredFromLeaseId, 'interrupted-lease');
  });
});
