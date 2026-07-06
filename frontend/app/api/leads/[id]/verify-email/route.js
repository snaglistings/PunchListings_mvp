/**
 * POST /api/leads/[id]/verify-email  — Step 1: send OTP  { action: 'send' }
 *                                    — Step 2: verify    { action: 'verify', otp: '123456' }
 * POST /api/leads/[id]/verify-phone  — same pattern
 */
import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

// Shared handler for email + phone verification
async function handleVerify(req, params, type) {
  const { id } = await params;
  const D = await db();
  const lead = await D.collection('leads').findOne({ id });
  if (!lead) return json({ error: 'lead not found' }, 404);

  const body = await req.json();
  const action = body.action || 'send';

  if (action === 'send') {
    // Generate OTP (mocked — real: send via Twilio/Resend)
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const now  = new Date();
    await D.collection('lead_verifications').updateOne(
      { leadId: id, type },
      { $set: { leadId: id, type, code, verified: false, attempts: 0, createdAt: now, expiresAt: new Date(now.getTime() + 10 * 60 * 1000) } },
      { upsert: true }
    );
    // In production: send SMS/email. Here we return code in DEV for demo.
    return json({ ok: true, sent: true, _devCode: code, message: `OTP sent to ${type === 'email' ? lead.email : lead.phone}` });
  }

  if (action === 'verify') {
    const { otp } = body;
    if (!otp) return json({ error: 'otp required' }, 400);
    const rec = await D.collection('lead_verifications').findOne({ leadId: id, type });
    if (!rec) return json({ error: 'no OTP sent yet — call with action:send first' }, 400);
    if (rec.verified) return json({ ok: true, alreadyVerified: true });
    if (new Date(rec.expiresAt) < new Date()) return json({ error: 'OTP expired' }, 410);
    if ((rec.attempts || 0) >= 5) return json({ error: 'Too many attempts' }, 429);

    if (otp !== rec.code) {
      await D.collection('lead_verifications').updateOne({ leadId: id, type }, { $inc: { attempts: 1 } });
      return json({ error: 'Incorrect OTP', attemptsLeft: 5 - (rec.attempts + 1) }, 422);
    }

    await D.collection('lead_verifications').updateOne(
      { leadId: id, type },
      { $set: { verified: true, verifiedAt: new Date() } }
    );

    // Re-score the lead now that verification changed
    await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL || ''}/api/leads/${id}/score`, { method: 'POST' });

    return json({ ok: true, verified: true });
  }

  return json({ error: 'action must be send or verify' }, 400);
}

export function POST(req, { params }) { return handleVerify(req, params, 'email'); }
