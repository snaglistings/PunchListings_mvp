import { assertRuntime } from './build-safety.mjs';
import { MongoClient } from 'mongodb';
import {runtimeDatabaseConfig,verifyReadiness} from './database-config.mjs';

let cached = global._punchlistings_mongo;
if (!cached) {
  cached = global._punchlistings_mongo = { client: null, dbPromise: null };
}

export function isDatabaseUnavailable(err) {
  return ['MongoServerSelectionError','MongoNetworkError','MongoNetworkTimeoutError','MongoWaitQueueTimeoutError','MongoTopologyClosedError','MongoNotConnectedError'].includes(err?.name);
}

export async function getDb() {
  assertRuntime('MongoDB connection');
  const config=runtimeDatabaseConfig(),key=JSON.stringify(config);
  if(cached.configKey&&cached.configKey!==key)throw Error('Database configuration changed; restart required');
  if (!cached.dbPromise) {
    cached.configKey=key;
    const client = new MongoClient(config.uri, {
      serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000,
      waitQueueTimeoutMS: 5000, maxPoolSize: 20,
    });
    cached.client = client;
    cached.dbPromise = (async () => {
      try {
        await client.connect();
        const database = client.db(config.name);
        if(config.managed)await verifyReadiness(database,config);
        else if(config.mode==='isolated')await database.collection('users').createIndex({ email: 1 }, { unique: true, background: true });
        return database;
      } catch (error) {
        await client.close().catch(() => {});
        if (cached.client === client) { cached.client = null; cached.dbPromise = null; cached.configKey=null; }
        throw error;
      }
    })();
  }
  // The driver reconnects its established pool after transient outages.
  // Failed initial connections are discarded so the next request can retry.
  const database=await cached.dbPromise;
  if(config.managed)await verifyReadiness(database,config);
  return database;
}

// Cross-collection security-sensitive updates require replica-set transactions.
// There is deliberately no non-transactional fallback.
export async function withDatabaseTransaction(D, operation) {
  if (typeof operation !== 'function' || !D || typeof cached.client?.startSession !== 'function') {
    throw new Error('MongoDB transaction unavailable');
  }
  if (await getDb() !== D) throw new Error('MongoDB transaction database mismatch');
  const session = cached.client.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await operation(session);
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

export async function withGoogleRegistrationTransaction(D, operation) {
  return withDatabaseTransaction(D, operation);
}

export function haversineMiles(lat1, lon1, lat2, lon2) {
  const R = 3958.8;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
