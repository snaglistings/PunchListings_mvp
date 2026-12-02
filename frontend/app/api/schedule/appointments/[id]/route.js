import {appointmentInstant} from '@/lib/appointment-time.mjs';
import {getUserFromRequest} from '@/lib/jwt';
import {notifyJobUser,notifyJobPosted} from '@/lib/job-email';
import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

// Returns true if a proposed [start, end) on `date` overlaps with another
// non-cancelled appointment for the same pro (excluding the appointment being edited).
async function hasConflict(D, { proId, date, startTime, endTime, excludeId }) {
  const same = await D.collection('appointments').find({
    proId,
    date,
    status: { $nin: ['cancelled', 'declined', 'rejected'] },
    id: { $ne: excludeId },
  }).toArray();
  return same.some(a => a.startTime < endTime && startTime < (a.endTime || a.startTime));
}

export async function PATCH(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const { status, date, startTime, endTime, notes, requesterRole, jobId, alarm } = body;
    const D = await db();

    const appt = await D.collection('appointments').findOne({ id });
    if (!appt) return json({ error: 'not found' }, 404);

    const actor=await getUserFromRequest(req,D);
    const owner=await D.collection('pro_profiles').findOne({id:appt.proId});
    if(!actor||!((actor.role==='client'&&actor.id===appt.clientId)||(actor.role==='pro'&&actor.id===owner?.userId))) return json({error:'forbidden'},403);
    if(requesterRole&&requesterRole!==actor.role) return json({error:'forbidden'},403);
    if(['reschedule_approved','reschedule_rejected'].includes(status)&&actor.role!=='client') return json({error:'forbidden'},403);
    const updates = { updatedAt: new Date() };
    if (notes   !== undefined) updates.notes  = notes;
    if (jobId   !== undefined) updates.jobId  = jobId;
    if (alarm   !== undefined) updates.alarm  = alarm;

    const isTimeChange = !!(date || startTime || endTime);

    if (status === 'reschedule_approved') {
      // Client approves → apply pending time, resolve to confirmed
      const newDate  = appt.pendingDate      || appt.date;
      const newStart = appt.pendingStartTime || appt.startTime;
      const newEnd   = appt.pendingEndTime   || appt.endTime;

      // Guard: applying the pending time must not now clash with another appt
      if (await hasConflict(D, { proId: appt.proId, date: newDate, startTime: newStart, endTime: newEnd, excludeId: id })) {
        return json({ error: 'proposed time conflicts with another appointment' }, 409);
      }

      updates.date = newDate; updates.startTime = newStart; updates.endTime = newEnd;
      updates.status = 'confirmed';
      updates.pendingDate = null; updates.pendingStartTime = null; updates.pendingEndTime = null;

      const pro = await D.collection('pro_profiles').findOne({ id: appt.proId });
      if (pro) await D.collection('notifications').insertOne({
        id: uuidv4(), userId: pro.userId, type: 'appointment',
        title: 'Reschedule approved',
        body: `${appt.clientName} approved the new time: ${updates.date} at ${updates.startTime}`,
        link: '/pro/dashboard?tab=schedule', read: false, createdAt: new Date(),
      });

    } else if (status === 'reschedule_rejected') {
      // Client rejects → clear pending, keep original confirmed
      updates.status = 'confirmed';
      updates.pendingDate = null; updates.pendingStartTime = null; updates.pendingEndTime = null;
      const pro = await D.collection('pro_profiles').findOne({ id: appt.proId });
      if (pro) await D.collection('notifications').insertOne({
        id: uuidv4(), userId: pro.userId, type: 'appointment',
        title: 'Reschedule declined',
        body: `${appt.clientName} declined your reschedule request`,
        link: '/pro/dashboard?tab=schedule', read: false, createdAt: new Date(),
      });

    } else if (isTimeChange && requesterRole === 'pro' && appt.clientId) {
      // Pro reschedules a booked appointment → client must approve.
      // Guard: the proposed pending time must not overlap another appointment.
      const newDate  = date      || appt.date;
      const newStart = startTime || appt.startTime;
      const newEnd   = endTime   || appt.endTime;
      if (await hasConflict(D, { proId: appt.proId, date: newDate, startTime: newStart, endTime: newEnd, excludeId: id })) {
        return json({ error: 'proposed time conflicts with another appointment' }, 409);
      }
      updates.status            = 'pending_reschedule';
      updates.pendingDate       = newDate;
      updates.pendingStartTime  = newStart;
      updates.pendingEndTime    = newEnd;
      await D.collection('notifications').insertOne({
        id: uuidv4(), userId: appt.clientId, type: 'appointment',
        title: 'Reschedule proposed',
        body: `Your ${appt.service} appointment has a proposed change to ${updates.pendingDate} at ${updates.pendingStartTime}. Approve or decline.`,
        link: '/client/dashboard?tab=appointments', read: false, createdAt: new Date(),
      });

    } else if (isTimeChange) {
      // Direct reschedule (no client, or client-initiated)
      const newDate  = date      || appt.date;
      const newStart = startTime || appt.startTime;
      const newEnd   = endTime   || appt.endTime;
      if (await hasConflict(D, { proId: appt.proId, date: newDate, startTime: newStart, endTime: newEnd, excludeId: id })) {
        return json({ error: 'time conflicts with another appointment' }, 409);
      }
      updates.date = newDate; updates.startTime = newStart; updates.endTime = newEnd;
      if (appt.clientId) await D.collection('notifications').insertOne({
        id: uuidv4(), userId: appt.clientId, type: 'appointment',
        title: 'Appointment rescheduled',
        body: `Your ${appt.service} appointment moved to ${newDate} at ${newStart}`,
        link: '/client/dashboard?tab=appointments', read: false, createdAt: new Date(),
      });
    }

    // Direct status changes (confirm, cancel, complete, pending)
    if (status && !['reschedule_approved', 'reschedule_rejected'].includes(status) && !isTimeChange) {
      updates.status = status;
      if (status === 'cancelled') updates.cancelledAt = new Date();
      if (status === 'completed') updates.completedAt = new Date();
      if (appt.clientId && ['confirmed', 'cancelled', 'completed'].includes(status)) {
        await D.collection('notifications').insertOne({
          id: uuidv4(), userId: appt.clientId, type: 'appointment',
          title: `Appointment ${status}`,
          body: `Your appointment on ${appt.date} at ${appt.startTime} has been ${status}`,
          link: '/client/dashboard?tab=appointments', read: false, createdAt: new Date(),
        });
      }
    }

    if(updates.date||updates.startTime){
      try {updates.startsAt=appointmentInstant(updates.date||appt.date,updates.startTime||appt.startTime,body.utcOffset);updates.utcOffset=body.utcOffset;}
      catch {return json({error:'Valid UTC offset required for rescheduling'},400);}
    }
    await D.collection('appointments').updateOne({ id }, { $set: updates });
    const updated = await D.collection('appointments').findOne({ id });
    if(updated.status==='confirmed'&&(appt.status!=='confirmed'||appt.date!==updated.date||appt.startTime!==updated.startTime)) {
      const eventId=id+':'+updated.date+':'+updated.startTime;
      await notifyJobUser(D,updated.clientId,'appointment-confirmed',eventId,'/client/dashboard?tab=appointments').catch(()=>{});
      await notifyJobUser(D,owner?.userId,'appointment-confirmed',eventId,'/pro/dashboard?tab=schedule').catch(()=>{});
    }
    return json({ ok: true, appointment: stripPwd(updated) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
