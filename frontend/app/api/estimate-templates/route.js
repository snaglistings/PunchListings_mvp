import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    if (!proId) return json([]);
    const D = await db();
    const tpls = await D.collection('estimate_templates').find({ proId }).sort({ createdAt: -1 }).toArray();
    return json(tpls.map(({ _id, ...rest }) => rest));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { proId, name, description, lineItems, markup, tax, notes } = body;
    if (!proId || !name) return json({ error: 'proId and name required' }, 400);
    const D = await db();
    const tpl = {
      id: uuidv4(),
      proId,
      name: String(name).slice(0, 100),
      description: String(description || '').slice(0, 300),
      lineItems: Array.isArray(lineItems) ? lineItems : [],
      markup: Number(markup || 0),
      tax: Number(tax || 0),
      notes: String(notes || '').slice(0, 1000),
      createdAt: new Date().toISOString()
    };
    await D.collection('estimate_templates').insertOne(tpl);
    const { _id, ...rest } = tpl;
    return json(rest, 201);
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
