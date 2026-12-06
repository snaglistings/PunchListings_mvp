/**
 * POST /api/invoices/[id]/send
 *
 * Three-way delivery for invoices:
 *   { channel: 'email', to, subject?, message? }  → Resend (mock fallback)
 *   { channel: 'sms',   to, message? }            → Twilio (mock when no FROM)
 *   { channel: 'link',  to? }                     → returns shareUrl + (optional) email/sms a short notice
 *
 * Appends history[] entry of type 'sent' so it shows in the audit trail.
 */
import { documentLinkOrigin } from '@/lib/password-reset-origin.mjs';
import { getUserFromRequest } from '@/lib/jwt';
import { uniqueDocument, documentOwner, revisionFilter } from '@/lib/document-workflow.mjs';
import { db, json } from '@/lib/api-helpers';
import { sendEmail } from '@/lib/email';
import { sendSms } from '@/lib/sms';
import { buildDocPdf } from '@/lib/pdf';
import { v4 as uuidv4 } from 'uuid';

function shareUrlFor(kind, id) {
  const origin = documentLinkOrigin(process.env.APP_ORIGIN, process.env.NODE_ENV);
  return origin ? origin + '/share/' + kind + '/' + encodeURIComponent(id) : null;
}

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const channel = body.channel || 'email';
    const to = (body.to || '').trim();

    const D = await db();
    const inv = await uniqueDocument(D,'invoices',id);
    if (!inv) return json({ error: 'not found' }, 404);

    const actor = await getUserFromRequest(req,D);
    const pro = await documentOwner(D,actor,inv);
    if (!pro) return json({error:'Only the document owner can send it'},403);
    const idShort = String(inv.id).slice(0, 8).toUpperCase();
    const shareUrl = shareUrlFor('invoice', inv.id, req);
    if (!shareUrl) return json({error:'Document link origin is not configured'},503);
    const bizName = pro?.businessName || 'Punchlistings';
    const total = `$${Number(inv.total || 0).toFixed(2)}`;

    let result;
    if (channel === 'email') {
      if (!to) return json({ error: 'recipient email required' }, 400);
      const subject = body.subject || `Invoice #${idShort} from ${bizName}`;
      const intro = body.message
        ? `<p style="font-family:system-ui;white-space:pre-wrap">${escapeHtml(body.message)}</p>`
        : `<p style="font-family:system-ui">Hi ${escapeHtml(inv.clientName || 'there')},</p>
           <p style="font-family:system-ui">Please find your invoice from <strong>${escapeHtml(bizName)}</strong> below.</p>`;
      const html = `${intro}
        <p style="font-family:system-ui;font-size:18px"><strong>Invoice #${idShort} — Total ${total}</strong></p>
        <p style="font-family:system-ui">
          <a href="${shareUrl}" style="background:#4f46e5;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">View & download invoice</a>
        </p>
        <p style="font-family:system-ui;color:#6b7280;font-size:12px">Or open this link: ${shareUrl}</p>
        <p style="font-family:system-ui;color:#6b7280;font-size:12px">The invoice PDF is attached to this email.</p>`;
      // Attach the same PDF the dashboard's PDF button produces.
      let attachments;
      try {
        const { bytes, filename } = await buildDocPdf({ kind: 'invoice', doc: inv, pro });
        attachments = [{ filename, content: Buffer.from(bytes) }];
      } catch (e) {
        console.error('[invoice send] PDF attachment failed, sending without it:', e?.message || e);
      }
      try { result = await sendEmail({ to, subject, html: attachments?.length ? html : html.replace(/<p[^>]*>The (invoice|estimate) PDF is attached to this email\.<\/p>/,''), body: `${subject}\n\n${shareUrl}`, attachments }); }
      catch { return json({error:'Email delivery failed. Check provider configuration and try again.'},502); }
      if (result?.mock) return json({error:'Email provider is not configured. Ask an administrator to configure Resend.'},503);
      if (result?.status !== 'sent' || !result.msgId) return json({error:'Email provider did not accept the message. Check recipient and provider logs before retrying.'},502);
    } else if (channel === 'sms') {
      if (!to) return json({ error: 'recipient phone required' }, 400);
      const text = body.message
        || `${bizName}: Invoice #${idShort} for ${total} is ready. View it here: ${shareUrl}`;
      result = await sendSms({ to, body: text });
      if (['error','failed','undelivered'].includes(result?.status)) return json({error:'SMS provider rejected the message. Check the phone number and provider logs.'},502);
    } else if (channel === 'link') {
      result = { shareUrl, mock: false };
    } else {
      return json({ error: `unknown channel '${channel}'` }, 400);
    }

    // Audit trail
    const historyEntry = {
      id: uuidv4(),
      type: result?.mock ? 'sms_simulated' : 'sent',
      at: new Date(),
      channel,
      to: to || null,
      actorRole: actor.role,
      actorId: actor.id,
      provider: result?.mock ? 'mock' : (channel === 'sms' ? 'twilio' : channel === 'email' ? 'resend' : 'link'),
      messageId: result?.msgId || result?.sid || null,
    };
    const changed = await D.collection('invoices').updateOne(
      revisionFilter(inv),
      { ...(result?.mock ? {} : { $set: { lastSentAt: new Date(), lastSentChannel: channel } }), $push: { history: historyEntry } }
    );

    if (!changed.matchedCount) return json({error:'Document changed; delivery may have been accepted. Check delivery history before retrying.'},409);
    return json({ ok: true, simulated: !!result?.mock, channel, shareUrl, result });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
