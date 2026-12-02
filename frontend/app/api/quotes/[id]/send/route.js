import {signEstimate} from '@/lib/estimate-share.mjs';
import {getUserFromRequest} from '@/lib/jwt';
import {notifyJobUser} from '@/lib/job-email';
/**
 * POST /api/quotes/[id]/send  — see /api/invoices/[id]/send for full doc.
 */
import { db, json } from '@/lib/api-helpers';
import { sendEmail } from '@/lib/email';
import { sendSms } from '@/lib/sms';
import { buildDocPdf } from '@/lib/pdf';
import { v4 as uuidv4 } from 'uuid';

function shareUrlFor(kind, id, req) {
  const base=new URL(process.env.APP_ORIGIN);
  if(base.protocol!=='https:'||base.username||base.password)throw Error('Invalid application origin');
  return new URL('/share/'+kind+'/'+encodeURIComponent(id),base).href+'#token='+signEstimate(id,Date.now()+7*86400000,process.env.ESTIMATE_SHARE_SECRET);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const channel = body.channel || 'email';
    const to = (body.to || '').trim();

    const D = await db();
    const q = await D.collection('quotes').findOne({ id });
    if (!q) return json({ error: 'not found' }, 404);
    const actor=await getUserFromRequest(req,D);
    const linkedJob=q.leadId ? await D.collection('jobs').findOne({leadId:q.leadId,assignedProId:q.proId}) : null;
    const own=await D.collection('pro_profiles').findOne({id:q.proId,userId:actor?.id});
    if(!actor||actor.role!=='pro'||!own) return json({error:'forbidden'},403);


    const pro = await D.collection('pro_profiles').findOne({ id: q.proId });
    const idShort = String(q.id).slice(0, 8).toUpperCase();
    const shareUrl = shareUrlFor('estimate', q.id, req);
    const bizName = pro?.businessName || 'Punchlistings';
    const total = `$${Number(q.total || 0).toFixed(2)}`;

    let result;
    if (channel === 'email') {
      const recipient=linkedJob?.clientId ? await D.collection('users').findOne({id:linkedJob.clientId,emailVerified:true}) : null;
      if(!recipient||to.toLowerCase()!==recipient.email.toLowerCase())return json({error:'Verified linked recipient required'},403);
      const subject = body.subject || `Estimate #${idShort} from ${bizName}`;
      const intro = body.message
        ? `<p style="font-family:system-ui;white-space:pre-wrap">${escapeHtml(body.message)}</p>`
        : `<p style="font-family:system-ui">Hi ${escapeHtml(q.clientName || 'there')},</p>
           <p style="font-family:system-ui">Here is your estimate from <strong>${escapeHtml(bizName)}</strong>.</p>`;
      const html = `${intro}
        <p style="font-family:system-ui;font-size:18px"><strong>Estimate #${idShort} — Total ${total}</strong></p>
        <p style="font-family:system-ui">
          <a href="${shareUrl}" style="background:#4f46e5;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">View & accept estimate</a>
        </p>
        <p style="font-family:system-ui;color:#6b7280;font-size:12px">Or open this link: ${shareUrl}</p>
        <p style="font-family:system-ui;color:#6b7280;font-size:12px">The estimate PDF is attached to this email.</p>`;
      // Attach the same PDF the dashboard's PDF button produces.
      let attachments;
      try {
        const { bytes, filename } = await buildDocPdf({ kind: 'estimate', doc: q, pro });
        attachments = [{ filename, content: Buffer.from(bytes) }];
      } catch (e) {
        console.error('[quote send] PDF attachment failed, sending without it:', e?.message || e);
      }
      result = await sendEmail({ to, subject, html, body: `${subject}\n\n${shareUrl}`, attachments });
    } else if (channel === 'sms') {
      if (!to) return json({ error: 'recipient phone required' }, 400);
      const text = body.message
        || `${bizName}: Estimate #${idShort} for ${total} is ready. View & accept here: ${shareUrl}`;
      result = await sendSms({ to, body: text });
    } else if (channel === 'link') {
      result = { shareUrl, mock: false };
    } else {
      return json({ error: `unknown channel '${channel}'` }, 400);
    }

    const historyEntry = {
      id: uuidv4(),
      type: 'sent',
      at: new Date(),
      channel,
      to: to || null,
      actorRole: body.actorRole || 'pro',
      actorId: body.actorId || null,
      provider: result?.mock ? 'mock' : (channel === 'sms' ? 'twilio' : channel === 'email' ? 'resend' : 'link'),
      messageId: result?.msgId || result?.sid || null,
    };
    await D.collection('quotes').updateOne(
      { id },
      { $set: { lastSentAt: new Date(), lastSentChannel: channel }, $push: { history: historyEntry } }
    );

    if(linkedJob?.clientId) await notifyJobUser(D,linkedJob.clientId,'quote-received',q.id,'/client/dashboard?tab=jobs').catch(()=>{});
    return json({ ok: true, channel, shareUrl, result });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
