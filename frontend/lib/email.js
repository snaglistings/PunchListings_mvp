/**
 * Email utility — Resend in production, mock when RESEND_API_KEY is unset.
 * Always logs to `email_logs` collection so admins can audit history.
 */
import { getDb } from './mongodb';
import { Resend } from 'resend';

const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const DEFAULT_FROM = process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev';
const resend = RESEND_API_KEY ? new Resend(RESEND_API_KEY) : null;

export async function sendEmail({ to, subject, body, html, from }) {
  const sender = from || DEFAULT_FROM;
  const htmlBody = html || (body ? `<pre style="font-family:system-ui;white-space:pre-wrap">${escapeHtml(body)}</pre>` : '');
  const log = {
    to, from: sender, subject, body: body || html || '',
    status: 'sent', createdAt: new Date().toISOString(),
    mock: !resend, provider: resend ? 'resend' : 'mock',
  };

  let msgId;
  if (resend) {
    try {
      const res = await resend.emails.send({ from: sender, to: [to], subject, html: htmlBody, text: body });
      if (res?.error) {
        log.status = 'error';
        log.error = res.error.message || String(res.error);
        console.error('[EMAIL Resend error]', log.error);
      } else {
        msgId = res?.data?.id;
      }
    } catch (e) {
      log.status = 'error';
      log.error = e.message;
      console.error('[EMAIL Resend exception]', e.message);
    }
  } else {
    msgId = '<' + Math.random().toString(36).slice(2) + '@punchlistings.mock>';
    console.log(`[EMAIL MOCK] To: ${to} | Subject: "${subject}" | msgId: ${msgId}`);
  }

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

  return { msgId: log.msgId, status: log.status, mock: log.mock };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
