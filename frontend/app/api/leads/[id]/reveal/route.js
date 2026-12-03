import {getUserFromRequest as actorFrom} from '@/lib/jwt';
import {ownedProfile,ownsJob,isAdmin,publicLead} from '@/lib/core-integrity.mjs';
import { db, json, stripPwd } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';
import { sendLeadNotificationSms } from '@/lib/sms';
import { publishLeadEvent } from '@/lib/realtime';
import { getQueue } from '@/lib/queue';
import { bootQueueWorkers } from '@/lib/queue-bootstrap';
import { SLA } from '@/lib/guarantee';

bootQueueWorkers();

// Default cap when the lead has no score yet.
const DEFAULT_MAX_UNLOCKS = 5;

export async function POST(req, { params }) {
  try {
    const { id } = await params;
    const body = await req.json();
    const { proId } = body;
    const D = await db();
    const pro = await ownedProfile(D,await actorFrom(req,D),proId);
    if(!pro||pro.id!==proId)return json({error:'forbidden'},403);
    const settings = await D.collection('settings').findOne({ id: 'global' });
    const lead = await D.collection('leads').findOne({ id });
    if (!lead) return json({ error: 'lead not found' }, 404);
    // Reject cancelled leads before any credit/pro check — client has withdrawn the request
    if (lead.status === 'cancelled') return json({ error: 'lead has been cancelled by the client', cancelled: true }, 410);
    if (!pro) return json({ error: 'pro not found' }, 404);
    // Use lead snapshot creditCost (risk-adjusted at creation), then service-level, then global default
    const svc = lead.serviceId ? await D.collection('services').findOne({ id: lead.serviceId }) : null;
    const cost = lead.creditCost ?? svc?.creditCost ?? settings?.leadCost ?? 5;
    if ((pro.credits || 0) < cost) return json({ error: 'not enough credits', needed: cost, balance: pro.credits || 0 }, 402);
    if ((lead.revealedBy || []).includes(proId))
      return json({ ok: true, alreadyRevealed: true, lead: stripPwd(lead), pro: stripPwd(pro) });

    // Resolve the lead's max-buyers cap from its score (falls back to default).
    const leadScore = await D.collection('lead_scores').findOne({ leadId: id });
    const MAX_UNLOCKS = leadScore?.maxBuyers ?? DEFAULT_MAX_UNLOCKS;

    // Refuse new reveals once the lead has hit the cap (status='closed').
    if (lead.status === 'closed' || (lead.revealedBy || []).length >= MAX_UNLOCKS) {
      return json({ error: 'lead is closed (max unlocks reached)', closed: true }, 409);
    }
    await D.collection('pro_profiles').updateOne({ id: proId }, { $inc: { credits: -cost } });

    // Compute next unlock count to decide if we should close
    const nextCount = (lead.revealedBy || []).length + 1;
    const nextStatus = nextCount >= MAX_UNLOCKS ? 'closed' : 'revealed';
    await D.collection('leads').updateOne(
      { id },
      { $addToSet: { revealedBy: proId }, $set: { status: nextStatus, ...(nextStatus === 'closed' ? { closedAt: new Date() } : {}) } }
    );
    const updatedPro = await D.collection('pro_profiles').findOne({ id: proId });
    const updatedLead = await D.collection('leads').findOne({ id });
    await D.collection('credits_transactions').insertOne({ id: uuidv4(), proId, leadId: id, amount: -cost, type: 'reveal', createdAt: new Date() });

    // ── Auto credit recharge ─────────────────────────────────────────────
    // If pro opted-in (autoRecharge.enabled) and balance dropped below threshold,
    // top up by `amount` credits (mock payment — uses stored payment method).
    if (pro.autoRecharge?.enabled && updatedPro.credits < (pro.autoRecharge.threshold || 5)) {
      const rechargeAmt = Math.max(1, Number(pro.autoRecharge.amount) || 20);
      const PRICE_PER_CREDIT = 1.50;
      const rechargeCost = Math.round(rechargeAmt * PRICE_PER_CREDIT * 100) / 100;
      await D.collection('pro_profiles').updateOne({ id: proId }, { $inc: { credits: rechargeAmt } });
      await D.collection('credits_transactions').insertOne({
        id: uuidv4(), proId, amount: rechargeAmt, type: 'auto_recharge',
        cost: rechargeCost, status: 'paid',
        paymentMethodId: pro.autoRecharge.paymentMethodId || 'mock_card',
        createdAt: new Date(),
      });
      await D.collection('notifications').insertOne({
        id: uuidv4(), userId: pro.userId, type: 'credit',
        title: `Auto-recharged ${rechargeAmt} credits`,
        body: `Balance dropped below threshold — added ${rechargeAmt} credits ($${rechargeCost}).`,
        link: '/credits', read: false, createdAt: new Date(),
      });
    }

    // Mock SMS: notify pro that they've unlocked a lead contact
    const proUser = await D.collection('users').findOne({ id: pro.userId });
    if (proUser?.phone || updatedLead?.phone) {
      await sendLeadNotificationSms({
        phone: proUser?.phone || '+14045550000',
        proName: pro.ownerName || pro.businessName,
        serviceSlug: updatedLead?.serviceSlug || 'home service',
        zip: updatedLead?.zip || pro.zip
      }).catch(() => {});
    }

    const finalPro = await D.collection('pro_profiles').findOne({ id: proId });

    // Realtime: notify other matched pros that the lead has a new unlock,
    // and broadcast a close event when the cap is hit.
    publishLeadEvent({
      type: nextStatus === 'closed' ? 'lead_closed' : 'lead_revealed',
      proId, // the pro who just unlocked — UI may use this to dedupe
      lead: stripPwd(updatedLead),
      unlockCount: nextCount,
      slotsLeft: Math.max(0, MAX_UNLOCKS - nextCount),
    });

    // ── Guaranteed leads: schedule automatic refund evaluation 73h after reveal ──
    // The worker is idempotent and a no-op for non-guaranteed leads.
    if (leadScore?.leadType === 'guaranteed') {
      getQueue('guarantee:evaluate')
        .add({ leadId: id, proId }, { delayMs: SLA.EVAL_DELAY_MS })
        .catch(() => {});
    }

    return json({ ok: true, pro: stripPwd(finalPro), lead: stripPwd(updatedLead), unlockCount: nextCount, closed: nextStatus === 'closed' });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
