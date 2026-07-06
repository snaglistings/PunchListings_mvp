import { db, json, stripPwd } from '@/lib/api-helpers';

export async function DELETE(req, { params }) {
  try {
    const { slotId } = await params;
    const D = await db();
    const slot = await D.collection('schedule_slots').findOne({ id: slotId });
    if (!slot) return json({ error: 'not found' }, 404);
    if (slot.isBooked) return json({ error: 'cannot delete a booked slot' }, 409);
    await D.collection('schedule_slots').deleteOne({ id: slotId });
    return json({ ok: true });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

// PATCH /api/schedule/slots/[slotId] — edit slot time with overlap guard
export async function PATCH(req, { params }) {
  try {
    const { slotId } = await params;
    const body = await req.json();
    const { date, startTime, endTime } = body;
    const D = await db();

    const slot = await D.collection('schedule_slots').findOne({ id: slotId });
    if (!slot) return json({ error: 'not found' }, 404);
    if (slot.isBooked) return json({ error: 'cannot edit a booked slot' }, 409);

    const newDate  = date      || slot.date;
    const newStart = startTime || slot.startTime;
    const newEnd   = endTime   || slot.endTime;
    if (newStart >= newEnd) return json({ error: 'endTime must be after startTime' }, 400);

    const others = await D.collection('schedule_slots').find({
      proId: slot.proId, date: newDate, id: { $ne: slotId },
    }).toArray();
    const overlap = others.some(s => s.startTime < newEnd && newStart < s.endTime);
    if (overlap) return json({ error: 'slot overlaps an existing slot' }, 409);

    await D.collection('schedule_slots').updateOne(
      { id: slotId },
      { $set: { date: newDate, startTime: newStart, endTime: newEnd, updatedAt: new Date() } }
    );
    const updated = await D.collection('schedule_slots').findOne({ id: slotId });
    return json({ ok: true, slot: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
