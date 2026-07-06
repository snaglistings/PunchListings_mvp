import { db, json, stripPwd } from '@/lib/api-helpers';

// GET /api/pro/activity?proId=xxx&limit=60
// Derives activity stream from existing collections (no separate collection needed)
export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    const limit = Math.min(100, parseInt(searchParams.get('limit') || '60', 10));
    if (!proId) return json({ error: 'proId required' }, 400);

    const D = await db();
    await D.collection('credits_transactions').createIndex({ proId: 1, createdAt: -1 }).catch(() => {});
    await D.collection('invoices').createIndex({ proId: 1, createdAt: -1 }).catch(() => {});
    await D.collection('quotes').createIndex({ proId: 1, createdAt: -1 }).catch(() => {});
    const [txns, invoices, quotes] = await Promise.all([
      D.collection('credits_transactions').find({ proId }).sort({ createdAt: -1 }).limit(40).toArray(),
      D.collection('invoices').find({ proId }).sort({ createdAt: -1 }).limit(20).toArray(),
      D.collection('quotes').find({ proId }).sort({ createdAt: -1 }).limit(20).toArray(),
    ]);

    const events = [];

    const TXN_META = {
      purchase:       { label: 'Credits purchased',    icon: 'ShoppingBag', color: 'green' },
      auto_recharge:  { label: 'Auto-recharged',       icon: 'Zap',         color: 'teal' },
      reveal:         { label: 'Lead revealed',        icon: 'Eye',         color: 'amber' },
      auto_reveal:    { label: 'Auto-matched lead',    icon: 'Zap',         color: 'purple' },
      auto_match_bonus:{ label:'Auto-match bonus',     icon: 'Gift',        color: 'indigo' },
      boost:          { label: 'Boost activated',      icon: 'Flame',       color: 'orange' },
      referral_bonus: { label: 'Referral bonus',       icon: 'Gift',        color: 'indigo' },
      refund:         { label: 'Refund received',      icon: 'CheckCircle', color: 'green' },
      admin_grant:    { label: 'Admin grant',          icon: 'Gift',        color: 'blue' },
      admin_deduct:   { label: 'Admin deduction',      icon: 'MinusCircle', color: 'red' },
    };

    for (const t of txns) {
      const m = TXN_META[t.type] || { label: (t.type || 'event').replace(/_/g, ' '), icon: 'Circle', color: 'gray' };
      events.push({
        id: t.id,
        type: t.type,
        label: m.label,
        icon: m.icon,
        color: m.color,
        detail: t.amount > 0 ? `+${t.amount} credits` : `${t.amount} credits`,
        meta: { amount: t.amount, cost: t.cost, leadId: t.leadId, couponCode: t.couponCode, note: t.note },
        createdAt: t.createdAt,
      });
    }

    for (const inv of invoices) {
      events.push({
        id: `inv-sent-${inv.id}`,
        type: 'invoice_sent',
        label: 'Invoice sent',
        icon: 'Receipt',
        color: 'blue',
        detail: `${inv.clientName || '—'} · $${(inv.total || 0).toFixed(2)}`,
        meta: { invoiceId: inv.id, total: inv.total, status: inv.status },
        createdAt: inv.createdAt,
      });
      if (inv.status === 'paid' && inv.paidAt) {
        events.push({
          id: `inv-paid-${inv.id}`,
          type: 'invoice_paid',
          label: 'Invoice paid',
          icon: 'CheckCircle',
          color: 'green',
          detail: `${inv.clientName || '—'} · $${(inv.total || 0).toFixed(2)}`,
          meta: { invoiceId: inv.id, total: inv.total },
          createdAt: inv.paidAt,
        });
      }
    }

    for (const q of quotes) {
      events.push({
        id: `q-${q.id}`,
        type: 'estimate_sent',
        label: 'Estimate sent',
        icon: 'FileText',
        color: 'violet',
        detail: `${q.clientName || '—'} · $${(q.total || 0).toFixed(2)}`,
        meta: { quoteId: q.id, total: q.total, status: q.status },
        createdAt: q.createdAt,
      });
    }

    events.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return json(events.slice(0, limit));
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
