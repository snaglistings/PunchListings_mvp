import { assertRuntime } from './build-safety.mjs';
import { MongoClient } from 'mongodb';

const uri = process.env.MONGO_URL;
const dbName = process.env.DB_NAME || 'punchlistings';

let cached = global._punchlistings_mongo;
if (!cached) {
  cached = global._punchlistings_mongo = { client: null, dbPromise: null };
}

export function isDatabaseUnavailable(err) {
  return ['MongoServerSelectionError','MongoNetworkError','MongoNetworkTimeoutError','MongoWaitQueueTimeoutError','MongoTopologyClosedError','MongoNotConnectedError'].includes(err?.name);
}

export async function getDb() {
  assertRuntime('MongoDB connection');
  if (!cached.dbPromise) {
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000,
      waitQueueTimeoutMS: 5000, maxPoolSize: 20,
    });
    cached.client = client;
    cached.dbPromise = (async () => {
      try {
        await client.connect();
        const database = client.db(dbName);
        database.collection('users').createIndex({ email: 1 }, { unique: true, background: true }).catch(() => {});
        return database;
      } catch (error) {
        await client.close().catch(() => {});
        if (cached.client === client) { cached.client = null; cached.dbPromise = null; }
        throw error;
      }
    })();
  }
  // The driver reconnects its established pool after transient outages.
  // Failed initial connections are discarded so the next request can retry.
  return cached.dbPromise;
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
