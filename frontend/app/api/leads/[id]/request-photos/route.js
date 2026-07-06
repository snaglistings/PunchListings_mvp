import { db, json } from '@/lib/api-helpers';
import { sendEmail } from '@/lib/email';

// POST /api/leads/[id]/request-photos  — pro requests more photos from client
export async function POST(req, { params }) {
  try {
    const D = await db();
    const lead = await D.collection('leads').findOne({ id: params.id });
    if (!lead) return json({ error: 'Lead not found' }, 404);
    if (!lead.email) return json({ error: 'No client email on file' }, 400);

    const serviceLabel = lead.serviceSlug || 'Home Service';
    const uploadUrl = `${process.env.NEXT_PUBLIC_BACKEND_URL || ''}/jobs/new`;

    await sendEmail({
      to: lead.email,
      subject: `A pro needs more photos for your ${serviceLabel} request`,
      html: `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto">
        <h2 style="color:#1e3a8a">Can you share a few more photos?</h2>
        <p>Hi ${lead.name || 'there'},</p>
        <p>A pro reviewing your <strong>${serviceLabel}</strong> request near ZIP <strong>${lead.zip}</strong>
           would like more photos or details to give you an accurate quote.</p>
        <p>Please reply to this email with photos attached, or submit a new request with the updated details.</p>
        <a href="${uploadUrl}"
           style="display:inline-block;background:#1e3a8a;color:#fff;padding:10px 22px;border-radius:8px;text-decoration:none;font-weight:600;margin-top:8px">
          Update your request
        </a>
        <p style="color:#6b7280;font-size:12px;margin-top:16px">
          You received this because you submitted a service request on Punchlistings.
        </p>
      </div>`,
    });

    // Log the request on the lead
    await D.collection('leads').updateOne(
      { id: params.id },
      { $push: { photoRequests: { requestedAt: new Date() } } }
    );

    return json({ ok: true });
  } catch (e) {
    return json({ error: e.message }, 500);
  }
}
