import { db, json, stripPwd } from '@/lib/api-helpers';
export async function GET() {
  const D = await db();
  const services = await D.collection('services').find({}).toArray();
  return json(services.map(stripPwd));
}
