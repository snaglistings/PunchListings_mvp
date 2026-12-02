import { MongoClient } from 'mongodb';

const uri = process.env.MONGO_URL;
const dbName = process.env.DB_NAME || 'punchlistings';

let cached = global._punchlistings_mongo;
if (!cached) {
  cached = global._punchlistings_mongo = { client: null, dbPromise: null };
}

export async function getDb() {
  if (!cached.client) {
    cached.client = new MongoClient(uri);
    await cached.client.connect();
    // Enforce unique email across all users (system-wide)
    cached.client.db(dbName).collection('users')
      .createIndex({ email: 1 }, { unique: true, background: true })
      .catch(() => {});
  }
  return cached.client.db(dbName);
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

export async function withDbTransaction(work){
 const D=await getDb();
 const session=cached.client.startSession();
 try{return await session.withTransaction(()=>work(D,session));}finally{await session.endSession();}
}
