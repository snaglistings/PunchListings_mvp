/**
 * Email utility — Resend in production, mock when RESEND_API_KEY is unset.
 * Always logs to `email_logs` collection so admins can audit history.
 */
import { getDb } from './mongodb';
import { Resend } from 'resend';

const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const DEFAULT_FROM = process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev';
const resend = RESEND_API_KEY ? new Resend(RESEND_API_KEY) : null;

// attachments: [{ filename, content }] where content is a Buffer/Uint8Array or base64 string.
export async function sendEmail({ to, subject, body, html, from, attachments, sensitive = false }) {
  const sender = from || DEFAULT_FROM;
  const htmlBody = html || (body ? `<pre style="font-family:system-ui;white-space:pre-wrap">${escapeHtml(body)}</pre>` : '');
  const log = {
    to, from: sender, subject, body: sensitive ? '[verification content redacted]' : body || html || '',
    status: 'sent', createdAt: new Date().toISOString(),
    mock: !resend, provider: resend ? 'resend' : 'mock',
  };

  let msgId;
  let failureCode = !resend ? 'EMAIL_PROVIDER_NOT_CONFIGURED' : null;
  if (resend) {
    try {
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
        log.error = res.error.message || String(res.error);
        console.error('[EMAIL Resend error]', sensitive ? '[redacted]' : log.error);
      } else {
        msgId = res?.data?.id;
        if (!msgId) { log.status = 'error'; failureCode='EMAIL_PROVIDER_NO_MESSAGE_ID'; log.error = 'Provider returned no message ID'; }
      }
    } catch (e) {
      log.status = 'error';
      failureCode='EMAIL_PROVIDER_EXCEPTION';
      log.error = e.message;
      console.error('[EMAIL Resend exception]', sensitive ? '[redacted]' : e.message);
    }
  } else {
    msgId = '<' + Math.random().toString(36).slice(2) + '@punchlistings.mock>';
    const attNote = Array.isArray(attachments) && attachments.length
      ? ` | Attachments: ${attachments.map(a => a.filename).join(', ')}` : '';
    console.log(`[EMAIL MOCK] To: ${to} | Subject: "${subject}" | msgId: ${msgId}${attNote}`);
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
    console.warn('[email] failed to persist email_logs row:', err?.message || err);
  }

  return { msgId: log.msgId, status: log.status, mock: log.mock, ...(failureCode?{failureCode}:{}) };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
