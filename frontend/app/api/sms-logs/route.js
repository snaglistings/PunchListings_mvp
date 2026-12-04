import {requireAdminOrSubAdmin} from '@/lib/rbac';
import { db, json } from '@/lib/api-helpers';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const requested=Number.parseInt(searchParams.get('limit')||'50',10);
    const limit=Number.isFinite(requested)?Math.max(1,Math.min(200,requested)):50;
    const D = await db();
    if(!await requireAdminOrSubAdmin(req,D))return json({error:'forbidden'},403);
    const logs = await D.collection('sms_logs').find({}).sort({ createdAt: -1 }).limit(limit).toArray();
    return json(logs.map(({ _id, ...l }) => l));
  } catch (err) {
    return json({ error: 'SMS logs unavailable' }, 500);
  }
}
