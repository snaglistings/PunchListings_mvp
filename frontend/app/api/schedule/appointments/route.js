import {appointmentInstant} from '@/lib/appointment-time.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';
import { sendAppointmentSms } from '@/lib/sms';
import { getUserFromRequest } from '@/lib/jwt';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const D = await db();
    const filter = {};
    if (searchParams.get('proId')) filter.proId = searchParams.get('proId');
    if (searchParams.get('clientId')) filter.clientId = searchParams.get('clientId');
    const appts = await D.collection('appointments').find(filter).sort({ date: 1, startTime: 1 }).toArray();
    return json(appts.map(stripPwd));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { proId, clientId, clientName, slotId, date, startTime, endTime, service, notes, leadId, jobId, alarm } = body;
    if ((!proId && !clientId) || !date || !startTime) return json({ error: 'proId or clientId, date, and startTime required' }, 400);
    const endT = endTime || startTime;
    const D = await db();
    const authUser = await getUserFromRequest(req, D);
    if (!authUser) return json({ error: 'Sign in to create a schedule item' }, 401);

    // Do not trust clientId from the browser. Clients may only create their
    // own appointment, while pros may only add items to their own calendar.
    let effectiveClientId = null;
    let effectiveClientName = clientName || 'Client';
    if (authUser.role === 'client') {
      effectiveClientId = authUser.id;
      effectiveClientName = authUser.name || 'Client';
    } else if (authUser.role === 'pro') {
      if (!proId) return json({ error: 'Pros must provide their own pro calendar' }, 400);
      const ownProfile = await D.collection('pro_profiles').findOne({ id: proId, userId: authUser.id });
      if (!ownProfile) return json({ error: 'You can only edit your own schedule' }, 403);
    } else {
      return json({ error: 'Only clients and pros can create schedule items' }, 403);
    }

    // Guard: double-booking on same pro/date within overlapping time (only when a pro is involved)
    if (proId) {
      const existing = await D.collection('appointments').find({
        proId, date, status: { $nin: ['cancelled', 'declined', 'rejected'] }
      }).toArray();
      const overlap = existing.some(a => a.startTime < endT && startTime < (a.endTime || a.startTime));
      if (overlap) return json({ error: 'time slot conflicts with an existing appointment' }, 409);
    }

    let startsAt=null;
    if(body.utcOffset!==undefined){try{startsAt=appointmentInstant(date,startTime,body.utcOffset);}catch{return json({error:'Invalid appointment UTC offset'},400);}}
    const appt = {
      startsAt, utcOffset:body.utcOffset||null,
      id: uuidv4(), proId, clientId: effectiveClientId, clientName: effectiveClientName,
      slotId: slotId || null, leadId: leadId || null, jobId: jobId || null,
      date, startTime, endTime: endT,
      service: service || '', notes: notes || '', status: 'pending',
      alarm: alarm || { enabled: false, minutesBefore: 30 },
      createdAt: new Date()
    };
    await D.collection('appointments').insertOne(appt);
    if (slotId) await D.collection('schedule_slots').updateOne({ id: slotId }, { $set: { isBooked: true, appointmentId: appt.id } });
    const pro = await D.collection('pro_profiles').findOne({ id: proId });
    if (pro) await D.collection('notifications').insertOne({
      id: uuidv4(), userId: pro.userId, type: 'appointment',
      title: 'Appointment request',
      body: `${effectiveClientName} requested ${service} on ${date} at ${startTime}`,
      link: '/pro/dashboard?tab=schedule', read: false, createdAt: new Date()
    });
    if (effectiveClientId) await D.collection('notifications').insertOne({
      id: uuidv4(), userId: effectiveClientId, type: 'appointment',
      title: 'Appointment booked',
      body: `Your appointment for ${service} on ${date} at ${startTime} is pending confirmation`,
      link: '/client/dashboard?tab=appointments', read: false, createdAt: new Date()
    });

    // Mock SMS: confirm appointment to client
    const clientUser = effectiveClientId ? await D.collection('users').findOne({ id: effectiveClientId }) : null;
    const clientPhone = clientUser?.phone || body.clientPhone || '+14045550001';
    if (pro) {
      await sendAppointmentSms({
        phone: clientPhone,
        clientName: effectiveClientName,
        proBusinessName: pro.businessName,
        date,
        startTime,
        service: service || 'home service'
      }).catch(() => {});
    }

    return json({ ok: true, appointment: stripPwd(appt) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
