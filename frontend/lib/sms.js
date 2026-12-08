/**
 * SMS utility — Twilio in production, mock when Twilio creds are unset or no FROM number.
 * Always logs to `sms_logs` for audit.
 */
import { getDb } from './mongodb';
import { assertLiveProviderAllowed } from './provider-safety.mjs';

const SID = process.env.TWILIO_ACCOUNT_SID || '';
const TOKEN = process.env.TWILIO_AUTH_TOKEN || '';
const FROM = process.env.TWILIO_FROM_NUMBER || '';

let _client = null;
function getClient() {
  if (!SID || !TOKEN) return null;
  if (!_client) {
    try {
      // Lazy require so Node 14/edge runtimes don't pull twilio at import time
      // eslint-disable-next-line global-require
      const Twilio = require('twilio');
      _client = Twilio(SID, TOKEN);
    } catch (e) {
      console.error('[SMS] failed to load twilio SDK:', e.message);
    }
  }
  return _client;
}

export async function sendSms({ to, body, from, sensitive = false }) {
  const sender = from || FROM;
  // Default to simulation until campaign approval and consent enforcement are ready.
  const liveRequested = process.env.TWILIO_MODE === 'live' && process.env.SMS_LIVE_APPROVED === 'true';
  if (liveRequested) assertLiveProviderAllowed('SMS');
  const client = liveRequested ? getClient() : null;
  const useMock = !client || !sender;
  const log = {
    to: to || 'unknown',
    from: sender || '+15005550006',
    body: sensitive ? '[verification content redacted]' : body,
    status: useMock ? 'queued' : 'pending',
    createdAt: new Date().toISOString(),
    mock: useMock,
    provider: useMock ? 'mock' : 'twilio',
  };

  let sid;
  if (!useMock) {
    try {
      const msg = await client.messages.create({ to, from: sender, body });
      sid = msg.sid;
      log.status = msg.status || 'sent';
    } catch (e) {
      log.status = 'error';
      log.error = e.message;
      console.error('[SMS Twilio error]', sensitive ? '[redacted]' : e.message);
    }
  } else {
    sid = 'SM' + Math.random().toString(36).slice(2, 14).toUpperCase() +
                Math.random().toString(36).slice(2, 6).toUpperCase();
    console.log('[SMS MOCK] Simulated message; no provider delivery');
  }

  if(sensitive && log.error)log.error='Provider rejected verification message';
  log.sid = sid || null;
  try {
    const db = await getDb();
    await db.collection('sms_logs').insertOne({ ...log });
  } catch (err) {
    console.warn('[sms] failed to persist sms_logs row:', err?.message || err);
  }

  return { sid: log.sid, status: log.status, to: log.to, body: sensitive ? undefined : body, mock: log.mock };
}

export async function sendAppointmentSms({ phone, clientName, proBusinessName, date, startTime, service }) {
  const body = `Punchlistings: Hi ${clientName}, your ${service} appointment with ${proBusinessName} on ${date} at ${startTime} is confirmed. Reply STOP to opt out.`;
  return sendSms({ to: phone, body });
}

export async function sendLeadNotificationSms({ phone, proName, serviceSlug, zip }) {
  const body = `Punchlistings: Hi ${proName}, a new ${serviceSlug} lead is available in ZIP ${zip}. Log in to reveal contact info.`;
  return sendSms({ to: phone, body });
}
