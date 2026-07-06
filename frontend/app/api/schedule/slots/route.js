import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    const date = searchParams.get('date');
    if (!proId) return json([]);
    const D = await db();
    const filter = { proId };
    if (date) {
      filter.date = date;
    } else {
      const today = new Date().toISOString().split('T')[0];
      const future = new Date(Date.now() + 21 * 86400000).toISOString().split('T')[0];
      filter.date = { $gte: today, $lte: future };
    }
    const slots = await D.collection('schedule_slots').find(filter).sort({ date: 1, startTime: 1 }).toArray();
    return json(slots.map(stripPwd));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { proId, date, startTime, endTime } = body;
    if (!proId || !date || !startTime || !endTime) return json({ error: 'proId, date, startTime, endTime required' }, 400);
    if (startTime >= endTime) return json({ error: 'endTime must be after startTime' }, 400);
    const D = await db();

    // Guard: overlapping existing slot
    const existing = await D.collection('schedule_slots').find({ proId, date }).toArray();
    const overlap = existing.some(s => s.startTime < endTime && startTime < s.endTime);
    if (overlap) return json({ error: 'slot overlaps an existing slot' }, 409);

    const slot = { id: uuidv4(), proId, date, startTime, endTime, isBooked: false, appointmentId: null, createdAt: new Date() };
    await D.collection('schedule_slots').insertOne(slot);
    return json({ ok: true, slot: stripPwd(slot) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
