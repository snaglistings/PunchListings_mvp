import { MongoClient } from 'mongodb';
import {databaseConfig,connectionPool} from './database-config.mjs';
const pool=globalThis.__pl_guarded_mongo??(globalThis.__pl_guarded_mongo=connectionPool(uri=>new MongoClient(uri,{maxPoolSize:10,minPoolSize:0,serverSelectionTimeoutMS:5000,connectTimeoutMS:5000,waitQueueTimeoutMS:5000,socketTimeoutMS:10000})));
export async function getDb(){return pool.get(databaseConfig());}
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
