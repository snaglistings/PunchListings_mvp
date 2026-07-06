import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const D = await db();
    const filter = {};
    if (searchParams.get('clientId')) filter.clientId = searchParams.get('clientId');
    if (searchParams.get('proId')) filter.proId = searchParams.get('proId');
    const disputes = await D.collection('disputes').find(filter).sort({ createdAt: -1 }).toArray();
    return json(disputes.map(stripPwd));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { clientId, proId, leadId, subject, description } = body;
    if (!subject || !description) return json({ error: 'subject and description required' }, 400);
    const D = await db();
    const dispute = { id: uuidv4(), clientId: clientId || null, proId: proId || null, leadId: leadId || null, subject, description, status: 'open', resolution: '', createdAt: new Date() };
    await D.collection('disputes').insertOne(dispute);
    return json({ ok: true, dispute: stripPwd(dispute) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
