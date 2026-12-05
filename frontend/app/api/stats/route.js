import { db, json, stripPwd } from '@/lib/api-helpers';

export async function GET() {
  try {
    const D = await db();
    const [users, pros, leads, quotes, invoices, services] = await Promise.all([
      D.collection('users').countDocuments(),
      D.collection('pro_profiles').countDocuments(),
      D.collection('leads').countDocuments(),
      D.collection('quotes').countDocuments(),
      D.collection('invoices').countDocuments(),
      D.collection('services').countDocuments()
    ]);
    const recentLeads = await D.collection('leads').find({}).sort({ createdAt: -1 }).limit(5).toArray();
    return json({ users, pros, leads, quotes, invoices, services, recentLeads: recentLeads.map(stripPwd) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
