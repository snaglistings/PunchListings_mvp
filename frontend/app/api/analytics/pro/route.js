import { db, json, round2, stripPwd } from '@/lib/api-helpers';
import { getUserFromRequest } from '@/lib/jwt';

function startOfDayUTC(d) {
  const x = new Date(d);
  x.setUTCHours(0, 0, 0, 0);
  return x;
}

function pct(curr, prev) {
  if (!prev || prev === 0) return curr > 0 ? 100 : 0;
  return Math.round(((curr - prev) / prev) * 100);
}

// Aggregate counts per UTC day for a collection (current + previous window in one pass)
async function dailyCounts(collection, matchFilter, periodStart, prevPeriodStart, dateField = '$createdAt') {
  const pipeline = [
    { $match: matchFilter },
    {
      $facet: {
        current: [
          { $match: { [dateField.replace('$', '')]: { $gte: periodStart } } },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: dateField, timezone: 'UTC' } },
              count: { $sum: 1 },
            },
          },
        ],
        previous: [
          { $match: { [dateField.replace('$', '')]: { $gte: prevPeriodStart, $lt: periodStart } } },
          { $group: { _id: null, count: { $sum: 1 } } },
        ],
      },
    },
  ];
  const [result] = await collection.aggregate(pipeline).toArray();
  const byDay = {};
  for (const row of result.current) byDay[row._id] = row.count;
  return { byDay, currentTotal: Object.values(byDay).reduce((s, n) => s + n, 0), previousTotal: result.previous[0]?.count || 0 };
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    const days = Math.max(1, Math.min(365, parseInt(searchParams.get('days') || '30', 10)));
    if (!proId) return json({ error: 'proId required' }, 400);
    const D = await db();

    // Auth: must be logged in as the pro who owns this proId, or an admin.
    const user = await getUserFromRequest(req, D);
    if (!user) return json({ error: 'authentication required' }, 401);
    if (user.role !== 'admin') {
      const profile = await D.collection('pro_profiles').findOne({ id: proId }, { projection: { _id: 0, userId: 1 } });
      if (!profile || profile.userId !== user.id) return json({ error: 'forbidden' }, 403);
    }
    const now = new Date();
    const periodStart = startOfDayUTC(new Date(now.getTime() - (days - 1) * 86400000));
    const prevPeriodStart = startOfDayUTC(new Date(periodStart.getTime() - days * 86400000));

    // ── 1. Counts per day + previous totals via $group / $facet (no full collection scan)
    const [leadsAgg, quotesAgg, invoicesAgg, paidByDayAgg, paidPrevAgg, reviewsAgg, statusAgg, txns] = await Promise.all([
      dailyCounts(D.collection('leads'), { revealedBy: proId }, periodStart, prevPeriodStart),
      dailyCounts(D.collection('quotes'), { proId }, periodStart, prevPeriodStart),
      dailyCounts(D.collection('invoices'), { proId }, periodStart, prevPeriodStart),
      // Paid invoices with revenue per day (current period)
      D.collection('invoices').aggregate([
        { $match: { proId, status: 'paid', paidAt: { $exists: true, $ne: null } } },
        { $match: { paidAt: { $gte: periodStart } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$paidAt', timezone: 'UTC' } },
            count: { $sum: 1 },
            revenue: { $sum: '$total' },
          },
        },
      ]).toArray(),
      // Paid invoices revenue previous period
      D.collection('invoices').aggregate([
        { $match: { proId, status: 'paid', paidAt: { $gte: prevPeriodStart, $lt: periodStart } } },
        { $group: { _id: null, count: { $sum: 1 }, revenue: { $sum: '$total' } } },
      ]).toArray(),
      // Reviews aggregate (avg + count)
      D.collection('reviews').aggregate([
        { $match: { proId } },
        { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
      ]).toArray(),
      // Invoice status breakdown (period)
      D.collection('invoices').aggregate([
        { $match: { proId, createdAt: { $gte: periodStart } } },
        { $group: { _id: { $ifNull: ['$status', 'unpaid'] }, count: { $sum: 1 }, amount: { $sum: '$total' } } },
        { $project: { _id: 0, status: '$_id', count: 1, amount: { $round: ['$amount', 2] } } },
      ]).toArray(),
      D.collection('credits_transactions').find({ proId }).sort({ createdAt: -1 }).limit(20).toArray(),
    ]);

    // ── Auto-match bonus aggregate (current window) ─────────────────────
    const bonusAgg = await D.collection('credits_transactions').aggregate([
      { $match: { proId, type: 'auto_match_bonus', createdAt: { $gte: periodStart } } },
      { $group: { _id: null, bonusTotal: { $sum: '$amount' }, matchCount: { $sum: 1 }, lastBonusAt: { $max: '$createdAt' } } },
    ]).toArray();
    const autoMatch = {
      bonusTotal: round2(bonusAgg[0]?.bonusTotal || 0),
      matchCount: bonusAgg[0]?.matchCount || 0,
      lastBonusAt: bonusAgg[0]?.lastBonusAt || null,
    };

    // ── 2. Build time series from per-day buckets
    const labelFmt = days <= 14 ? { weekday: 'short' } : { month: 'short', day: 'numeric' };
    const paidByDay = {};
    for (const r of paidByDayAgg) paidByDay[r._id] = { count: r.count, revenue: round2(r.revenue || 0) };
    const timeSeries = Array.from({ length: days }, (_, i) => {
      const day = new Date(periodStart.getTime() + i * 86400000);
      const k = day.toISOString().split('T')[0];
      return {
        date: k,
        label: day.toLocaleDateString('en-US', labelFmt),
        leads: leadsAgg.byDay[k] || 0,
        quotes: quotesAgg.byDay[k] || 0,
        invoices: invoicesAgg.byDay[k] || 0,
        revenue: paidByDay[k]?.revenue || 0,
      };
    });

    const totalLeads = leadsAgg.currentTotal;
    const totalQuotes = quotesAgg.currentTotal;
    const totalInvoices = invoicesAgg.currentTotal;
    const totalPaid = Object.values(paidByDay).reduce((s, x) => s + x.count, 0);
    const revenue = round2(Object.values(paidByDay).reduce((s, x) => s + x.revenue, 0));
    const prevRevenue = round2(paidPrevAgg[0]?.revenue || 0);

    // ── 3. Revenue by service via $lookup pipeline
    const byServiceArr = await D.collection('invoices').aggregate([
      { $match: { proId, status: 'paid', createdAt: { $gte: periodStart } } },
      { $lookup: { from: 'quotes', localField: 'quoteId', foreignField: 'id', as: 'quote' } },
      { $unwind: { path: '$quote', preserveNullAndEmptyArrays: true } },
      { $lookup: { from: 'leads', localField: 'quote.leadId', foreignField: 'id', as: 'lead' } },
      { $unwind: { path: '$lead', preserveNullAndEmptyArrays: true } },
      { $lookup: { from: 'services', localField: 'lead.serviceId', foreignField: 'id', as: 'service' } },
      { $unwind: { path: '$service', preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: { $ifNull: ['$service.name', { $ifNull: ['$lead.serviceSlug', 'Other'] }] },
          count: { $sum: 1 },
          revenue: { $sum: '$total' },
        },
      },
      { $project: { _id: 0, name: '$_id', count: 1, revenue: { $round: ['$revenue', 2] } } },
      { $sort: { revenue: -1 } },
    ]).toArray();

    return json({
      range: { days, periodStart: periodStart.toISOString(), periodEnd: now.toISOString() },
      totals: {
        leads: totalLeads,
        quotes: totalQuotes,
        invoices: totalInvoices,
        paidInvoices: totalPaid,
        revenue,
        avgInvoice: totalPaid ? round2(revenue / totalPaid) : 0,
      },
      deltas: {
        leads: pct(totalLeads, leadsAgg.previousTotal),
        quotes: pct(totalQuotes, quotesAgg.previousTotal),
        invoices: pct(totalInvoices, invoicesAgg.previousTotal),
        revenue: pct(revenue, prevRevenue),
      },
      conversion: {
        leadToQuote: totalLeads ? Math.round((totalQuotes / totalLeads) * 100) : 0,
        quoteToInvoice: totalQuotes ? Math.round((totalInvoices / totalQuotes) * 100) : 0,
        invoiceToPaid: totalInvoices ? Math.round((totalPaid / totalInvoices) * 100) : 0,
      },
      reviews: {
        count: reviewsAgg[0]?.count || 0,
        avg: reviewsAgg[0]?.avg ? round2(reviewsAgg[0].avg) : 0,
      },
      timeSeries,
      funnel: [
        { stage: 'Leads', count: totalLeads },
        { stage: 'Quotes', count: totalQuotes },
        { stage: 'Invoices', count: totalInvoices },
        { stage: 'Paid', count: totalPaid },
      ],
      byService: byServiceArr,
      byStatus: statusAgg,
      autoMatch,
      recentTransactions: txns.map(stripPwd),
    });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}
