import {getUserFromRequest} from '@/lib/jwt';
import {withDbTransaction} from '@/lib/mongodb';
import {enqueueEmail} from '@/lib/email-queue.mjs';
import {lowCreditCrossed} from '@/lib/phase4-events.mjs';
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
    const actor=await getUserFromRequest(req,D);
    if(!actor||actor.role!=='pro'||typeof proId!=='string')return json({error:'forbidden'},403);
    const pro = await D.collection('pro_profiles').findOne({ id: proId,userId:actor.id });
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
    if(!Number.isSafeInteger(cost)||cost<=0||!Number.isSafeInteger(MAX_UNLOCKS)||MAX_UNLOCKS<=0)return json({error:'invalid credit configuration'},503);
    const result=await withDbTransaction(async(D,session)=>{
      const current=await D.collection('leads').findOne({id},{session});
      const wallet=await D.collection('pro_profiles').findOne({id:proId,userId:actor.id},{session});
      if(!current||!wallet)return {error:'not found',code:404};
      if((current.revealedBy||[]).includes(proId))return {already:true,updatedLead:current,updatedPro:wallet};
      if(['closed','cancelled'].includes(current.status)||(current.revealedBy||[]).length>=MAX_UNLOCKS)return {error:'lead closed',code:409};
      if(!Number.isSafeInteger(wallet.credits)||wallet.credits<cost)return {error:'not enough credits',code:402};
      const nextCount=(current.revealedBy||[]).length+1,nextStatus=nextCount>=MAX_UNLOCKS?'closed':'revealed';
      const txnId=uuidv4();
      await D.collection('pro_profiles').updateOne({_id:wallet._id},{$inc:{credits:-cost}},{session});
      await D.collection('leads').updateOne({_id:current._id},{$addToSet:{revealedBy:proId},$set:{status:nextStatus,...(nextStatus==='closed'?{closedAt:new Date()}:{})}},{session});
      await D.collection('credits_transactions').insertOne({id:txnId,proId,leadId:id,amount:-cost,type:'reveal',createdAt:new Date()},{session});
      if(process.env.TRANSACTIONAL_EMAIL_ENABLED==='true'&&lowCreditCrossed(wallet.credits,wallet.credits-cost))await enqueueEmail(D,{name:'low-credit-balance',eventId:txnId,userId:actor.id,path:'/pro/wallet'},session);
      return {nextCount,nextStatus,updatedLead:await D.collection('leads').findOne({id},{session}),updatedPro:await D.collection('pro_profiles').findOne({id:proId},{session})};
    });
    if(result.error)return json({error:result.error},result.code);
    if(result.already)return json({ok:true,alreadyRevealed:true,lead:stripPwd(result.updatedLead),pro:stripPwd(result.updatedPro)});
    const {nextCount,nextStatus,updatedLead,updatedPro}=result;
    // Mock auto-recharge intentionally retired: no credits without verified payment.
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
