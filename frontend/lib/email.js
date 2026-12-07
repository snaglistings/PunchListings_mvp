/**
 * Email utility — Resend in production, mock when RESEND_API_KEY is unset.
 * Always logs to `email_logs` collection so admins can audit history.
 */
import { getDb } from './mongodb';
import { Resend } from 'resend';

const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const DEFAULT_FROM = (process.env.RESEND_FROM_EMAIL || '').trim();
let resend;
function senderValid(value) {
  return typeof value === 'string' && value.length <= 320 && !/[\r\n]/.test(value) && /^(?:[^<>]+ <)?[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>?$/.test(value);
}

// attachments: [{ filename, content }] where content is a Buffer/Uint8Array or base64 string.
export async function sendEmail({ to, subject, body, html, from, attachments, sensitive = false }) {
  const sender = from || DEFAULT_FROM;
  // Central final guard covers direct capability sends and every outbox worker.
  const activated=process.env.APP_ENV==='production'&&process.env.NODE_ENV==='production'&&process.env.EMAIL_PROVIDER_ENABLED==='true';
  const configured = !!RESEND_API_KEY && activated && senderValid(sender);
  const mock = !RESEND_API_KEY;
  const htmlBody = html || (body ? `<pre style="font-family:system-ui;white-space:pre-wrap">${escapeHtml(body)}</pre>` : '');
  const log = {
    to, from: sender, subject, body: sensitive ? '[verification content redacted]' : body || html || '',
    status: mock ? 'simulated' : 'error', createdAt: new Date().toISOString(),
    mock, provider: mock ? 'mock' : 'resend',
  };

  let msgId;
  let failureCode = !configured ? (RESEND_API_KEY&&!activated?'EMAIL_PROVIDER_DISABLED':'EMAIL_PROVIDER_NOT_CONFIGURED') : null;
  if (configured) {
    try {
      resend ||= new Resend(RESEND_API_KEY);
      const payload = { from: sender, to: [to], subject, html: htmlBody, text: body };
      if (Array.isArray(attachments) && attachments.length) {
        payload.attachments = attachments.map(a => ({
          filename: a.filename,
          content: typeof a.content === 'string' ? a.content : Buffer.from(a.content),
        }));
      }
      const res = await resend.emails.send(payload);
      if (res?.error) {
        log.status = 'error';
        const kind=String(res.error.name||'');
        failureCode= ['validation_error','invalid_from_address','invalid_parameter','missing_required_field'].includes(kind)?'EMAIL_CONFIGURATION_OR_REQUEST_REJECTED':['invalid_api_key','missing_api_key','restricted_api_key'].includes(kind)?'EMAIL_PROVIDER_AUTH_FAILED':['rate_limit_exceeded','daily_quota_exceeded','monthly_quota_exceeded'].includes(kind)?'EMAIL_PROVIDER_LIMIT': 'EMAIL_PROVIDER_REJECTED';
        log.error = failureCode;
        console.error('[EMAIL Resend error]', failureCode);
      } else {
        msgId = typeof res?.data?.id === 'string' && res.data.id.trim() ? res.data.id : null;
        if (msgId) log.status = 'sent';
        if (!msgId) { log.status = 'error'; failureCode='EMAIL_PROVIDER_NO_MESSAGE_ID'; log.error = 'Provider returned no message ID'; }
      }
    } catch (e) {
      log.status = 'error';
      failureCode='EMAIL_PROVIDER_EXCEPTION';
      log.error = failureCode;
      console.error('[EMAIL Resend exception]', failureCode);
    }
  } else if (mock) {
    console.log('[EMAIL MOCK] Simulated message; no provider delivery');
  } else {
    console.warn('[EMAIL] Provider disabled or explicit sender configuration missing or invalid');
  }

  if(failureCode)log.failureCode=failureCode;
  if(sensitive && log.error){log.error='Provider rejected verification message';console.warn('[email verification]',failureCode);}
  log.msgId = msgId || null;
  try {
    const d = await getDb();
    await d.collection('email_logs').insertOne({ ...log });
  } catch (err) {
    // Logging to the email_logs collection is best-effort — if it fails we
    // still return success so the user-facing flow isn't blocked, but we
    // surface the failure so it's debuggable from server logs.
    console.warn('[email] failed to persist email_logs row');
  }

  return { msgId: log.msgId, status: log.status, mock: log.mock, ...(failureCode?{failureCode}:{}) };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
