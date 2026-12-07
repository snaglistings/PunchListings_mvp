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
import {claimDocumentDelivery,acknowledgeDocumentDelivery,releaseUnsentDelivery,recordDeliveryHistory,reconcileAcceptedDelivery} from '@/lib/document-delivery-ledger.mjs';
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
    if(!body||typeof body!=='object'||Array.isArray(body)||(body.to!=null&&typeof body.to!=='string'))return json({error:'Invalid delivery request'},400);
    const channel = body.channel || 'email';
    const to = (body.to || '').trim();

    const D = await db();
    const inv = await uniqueDocument(D,'invoices',id);
    if (!inv) return json({ error: 'not found' }, 404);

    const actor = await getUserFromRequest(req,D);
    const pro = await documentOwner(D,actor,inv);
    if (!pro) return json({error:'Only the document owner can send it'},403);
    if(Object.hasOwn(body,'reconcileDeliveryId')){
      const {status,...result}=await reconcileAcceptedDelivery(D,'invoices',inv,actor,body.reconcileDeliveryId);
      return json(result,status);
    }
    const idShort = String(inv.id).slice(0, 8).toUpperCase();
    const shareUrl = shareUrlFor('invoice', inv.id, req);
    if (!shareUrl) return json({error:'Document link origin is not configured'},503);
    const bizName = pro?.businessName || 'Punchlistings';
    const total = `$${Number(inv.total || 0).toFixed(2)}`;

    if(!['email','sms','link'].includes(channel))return json({error:'Unknown delivery channel'},400);
    if(channel==='email'&&!to)return json({error:'recipient email required'},400);
    if(channel==='sms'&&!to)return json({error:'recipient phone required'},400);
    if((body.subject!=null&&typeof body.subject!=='string')||(body.message!=null&&typeof body.message!=='string'))return json({error:'Invalid delivery text'},400);
    if(channel==='link'&&(body.resendOf!=null||body.resendKey!=null))return json({error:'Controlled resend requires email or SMS'},400);
    const claim=channel==='link'?null:await claimDocumentDelivery(D,'invoices',inv,actor,{channel,to,subject:body.subject,message:body.message,resendOf:body.resendOf,resendKey:body.resendKey});
    if(claim?.error)return json({error:claim.error},claim.status);
    let record=claim?.record;
    if(claim&&!claim.invoke&&record?.state!=='accepted')return json({error:'Delivery outcome requires reconciliation; do not resend blindly'},409);
    let result;
    if(claim&&!claim.invoke)result=record.receipt;
    else if (channel === 'email') {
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
      if (result?.mock || (result?.status==='error' && ['EMAIL_PROVIDER_DISABLED','EMAIL_PROVIDER_NOT_CONFIGURED'].includes(result?.failureCode))) {await releaseUnsentDelivery(D,record);return json({error:'Email provider is not configured. Ask an administrator to configure Resend.'},503);}
      if (result?.status !== 'sent' || !result.msgId) return json({error:'Email provider did not accept the message. Check recipient and provider logs before retrying.'},502);
    } else if (channel === 'sms') {
      const text = body.message
        || `${bizName}: Invoice #${idShort} for ${total} is ready. View it here: ${shareUrl}`;
      result = await sendSms({ to, body: text });
      if (!result?.sid||['error','failed','undelivered'].includes(result?.status)) return json({error:'SMS provider rejected the message. Check the phone number and provider logs.'},502);
    } else if (channel === 'link') {
      result = { shareUrl, mock: false };
    } else {
      return json({ error: `unknown channel '${channel}'` }, 400);
    }

    // Audit trail
    if(claim?.invoke)record=await acknowledgeDocumentDelivery(D,record,result);
    const historyEntry = {
      id: record?._id??uuidv4(),
      type: result?.mock ? 'sms_simulated' : 'sent',
      at: record?.acceptedAt??new Date(),
      channel,
      to: to || null,
      actorRole: actor.role,
      actorId: actor.id,
      provider: result?.mock ? 'mock' : (channel === 'sms' ? 'twilio' : channel === 'email' ? 'resend' : 'link'),
      messageId: result?.msgId || result?.sid || null,
    };
    const recorded=record?await recordDeliveryHistory(D,'invoices',inv,record,historyEntry):(await D.collection('invoices').updateOne(
      revisionFilter(inv),{ $set:{lastSentAt:new Date(),lastSentChannel:channel},$push:{history:historyEntry}}
    )).matchedCount===1;
    if (!recorded) return json({error:'Document changed; delivery may have been accepted. Check delivery history before retrying.'},409);
    return json({ ok: true, simulated: !!result?.mock, channel, shareUrl, result, ...(record?{deliveryId:record._id}:{}) });
  } catch (err) {
    return json({error:'Delivery could not be confirmed; reconcile before retrying'},500);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
