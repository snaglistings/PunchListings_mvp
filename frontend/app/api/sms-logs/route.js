import { db, json } from '@/lib/api-helpers';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const limit = parseInt(searchParams.get('limit') || '50');
    const D = await db();
    const logs = await D.collection('sms_logs').find({}).sort({ createdAt: -1 }).limit(limit).toArray();
    return json(logs.map(({ _id, ...l }) => l));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
