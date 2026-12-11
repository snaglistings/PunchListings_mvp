import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STAGING_COLLECTION_NAMES,
  STAGING_PROVISIONING_ID,
} from '../lib/staging-schema.mjs';
import {provisionConfig,provisionSynthetic} from '../lib/staging-provision.mjs';

const env = {
  APP_ENV: 'isolated',
  NODE_ENV: 'test',
  GITHUB_ACTIONS: 'true',
  CONFIRM_ISOLATED_STAGING: 'true',
  CONFIRM_SYNTHETIC_PROVISION: 'true',
  DB_NAME: 'policy_staging_mdb_ci',
  MONGO_URL: 'mongodb://127.0.0.1:42491/policy_staging_mdb_ci',
  TWILIO_MODE: 'mock',
  SMS_LIVE_APPROVED: 'false',
};

const clone = (value) => structuredClone(value);

function matches(document, filter = {}) {
  return Object.entries(filter).every(([key, expected]) => {
    const actual = document[key];
    if (expected && typeof expected === 'object' && '$ne' in expected) {
      return actual !== expected.$ne;
    }
    return JSON.stringify(actual) === JSON.stringify(expected);
  });
}

class Cursor {
  constructor(rows) {
    this.rows = rows;
  }
  limit(count) {
    return new Cursor(this.rows.slice(0, count));
  }
  async toArray() {
    return clone(this.rows);
  }
}

class MemoryCollection {
  constructor(database, name, options = {}) {
    this.database = database;
    this.name = name;
    this.options = clone(options);
    this.documents = new Map();
    this.indexes = [{name: '_id_', key: {_id: 1}, unique: true}];
  }

  async findOne(filter = {}) {
    const document = [...this.documents.values()].find((row) => matches(row, filter));
    return document ? clone(document) : null;
  }

  find(filter = {}) {
    return new Cursor([...this.documents.values()].filter((row) => matches(row, filter)));
  }

  async insertOne(document) {
    if (this.documents.has(document._id)) {
      const error = new Error('duplicate key');
      error.code = 11000;
      throw error;
    }
    this.documents.set(document._id, clone(document));
    this.database.writes += 1;
    return {insertedId: document._id};
  }

  async updateOne(filter, update, options = {}) {
    let document = [...this.documents.values()].find((row) => matches(row, filter));
    const inserted = !document && options.upsert === true;
    if (!document && !inserted) return {matchedCount: 0, modifiedCount: 0, upsertedCount: 0};

    if (inserted) {
      document = {};
      for (const [key, value] of Object.entries(filter)) {
        if (!(value && typeof value === 'object' && Object.keys(value).some((k) => k.startsWith('$')))) {
          document[key] = clone(value);
        }
      }
      for (const [key, value] of Object.entries(update.$setOnInsert || {})) {
        document[key] = clone(value);
      }
    }
    for (const [key, value] of Object.entries(update.$set || {})) document[key] = clone(value);
    for (const [key, value] of Object.entries(update.$addToSet || {})) {
      document[key] ||= [];
      if (!document[key].some((item) => JSON.stringify(item) === JSON.stringify(value))) {
        document[key].push(clone(value));
      }
    }
    if (inserted || document._id !== undefined) this.documents.set(document._id, document);
    this.database.writes += 1;
    return {matchedCount: inserted ? 0 : 1, modifiedCount: 1, upsertedCount: inserted ? 1 : 0};
  }

  async bulkWrite(operations) {
    for (const operation of operations) {
      const {filter, update, upsert} = operation.updateOne;
      await this.updateOne(filter, update, {upsert});
    }
    return {ok: 1};
  }

  listIndexes() {
    return new Cursor(this.indexes);
  }

  async createIndex(key, options = {}) {
    const index = {key: clone(key), ...clone(options)};
    index.name ||= Object.keys(key).map((field) => `${field}_${key[field]}`).join('_');
    this.indexes.push(index);
    this.database.writes += 1;
    return index.name;
  }
}

class MemoryDatabase {
  constructor() {
    this.databaseName = env.DB_NAME;
    this.collections = new Map();
    this.writes = 0;
  }

  collection(name) {
    if (!this.collections.has(name)) {
      this.collections.set(name, new MemoryCollection(this, name));
    }
    return this.collections.get(name);
  }

  async createCollection(name, options) {
    if (this.collections.has(name)) throw new Error('collection exists');
    this.collections.set(name, new MemoryCollection(this, name, options));
    this.writes += 1;
    return this.collection(name);
  }

  listCollections() {
    return new Cursor([...this.collections.entries()].map(([name, collection]) => ({
      name,
      options: clone(collection.options),
    })));
  }

  async command(command) {
    if (typeof command === 'string') assert.equal(command, 'ping');
    else assert.deepEqual(command, {ping: 1});
    return {ok: 1};
  }
}

test('isolated mocked provisioning completes deterministic fixtures and remains repeatable', async () => {
  const database = new MemoryDatabase();
  assert.equal(provisionConfig(env).name, env.DB_NAME);

  const first = await provisionSynthetic(database, env, {clock: () => new Date('2026-01-01T00:00:00.000Z')});
  assert.equal(first.status, 'completed');
  assert.equal(first.collectionCount, 59);
  assert.ok(database.collections.has('infrastructure_checks'));
  assert.ok(STAGING_COLLECTION_NAMES.every((name) => database.collections.has(name)));
  assert.equal(database.collections.has('categories'), false);
  assert.equal(database.collections.has('demo_initialization'), false);
  assert.equal(database.collections.has('migrations'), false);
  assert.equal(database.collections.get('infrastructure_checks').documents.get('synthetic-readiness-v2').state, 'completed');

  const writesAfterFirstRun = database.writes;
  const second = await provisionSynthetic(database, env, {clock: () => new Date('2026-01-01T00:00:00.000Z')});
  assert.equal(second.status, 'already-completed');
  assert.equal(database.writes, writesAfterFirstRun);
});

test('mocked provisioning refuses unknown collections before any write', async () => {
  const database = new MemoryDatabase();
  const unknown = await database.createCollection('unexpected_customer_data', {});
  database.writes = 0;
  await unknown.insertOne({_id: 'fixture-only'});
  database.writes = 0;

  await assert.rejects(provisionSynthetic(database, env), /Unexpected database collections/);
  assert.equal(database.writes, 0);
});

test('mocked provisioning refuses pre-existing non-fixture records before any write', async () => {
  const database = new MemoryDatabase();
  await database.createCollection('jobs', {});
  await database.collection('jobs').insertOne({_id: 'existing-record', id: 'existing-record'});
  database.writes = 0;

  await assert.rejects(provisionSynthetic(database, env), /Pre-existing records in jobs/);
  assert.equal(database.writes, 0);
});

test('managed staging target config passes exact synthetic safety checks without database writes', () => {
  const c = provisionConfig({
    ...env,
    APP_ENV: 'staging',
    DB_NAME: 'punchlistings_staging',
    MONGO_URL: 'mongodb+srv://pl_staging_app:fixture@pl-staging-01.ygcv3mk.mongodb.net/punchlistings_staging?retryWrites=true&w=majority&authSource=admin',
    DB_EXPECTED_HOST: 'pl-staging-01.ygcv3mk.mongodb.net',
    DB_INSTANCE_ID: 'pl-staging-01-v1',
    'PunchListings-Staging-Groq': 'fixture-staging-groq',
    GROQ_ENABLED: 'false',
    GROQ_LIVE_APPROVED: 'false',
  });
  assert.equal(c.mode,'staging');
  assert.equal(c.name,'punchlistings_staging');
  assert.equal(c.instance,'pl-staging-01-v1');
});
