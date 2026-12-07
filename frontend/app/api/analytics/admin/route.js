import { db, json, round2, homeProScore } from '@/lib/api-helpers';
import {requireRole,PERMISSIONS} from '@/lib/rbac';

function startOfDayUTC(d) {
  const x = new Date(d);
  x.setUTCHours(0, 0, 0, 0);
  return x;
}

function pct(curr, prev) {
  if (!prev || prev === 0) return curr > 0 ? 100 : 0;
  return Math.round(((curr - prev) / prev) * 100);
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const D=await db();if(!await requireRole(req,D,PERMISSIONS['analytics.view']))return json({error:'forbidden'},403);
    const raw=Number.parseInt(searchParams.get('days')||'30',10),days=Number.isFinite(raw)?Math.max(1,Math.min(365,raw)):30;
    const now = new Date();
    const periodStart = startOfDayUTC(new Date(now.getTime() - (days - 1) * 86400000));
    const prevPeriodStart = startOfDayUTC(new Date(periodStart.getTime() - days * 86400000));

    // ── Single-pass $group pipelines ─────────────────────────────────────
    const [
      userTotalsAgg,
      userPeriodAgg,
      userDailyAgg,
      leadsTotalsAgg,
      leadsDailyAgg,
      invoicesTotalsAgg,
      invoicesPaidDailyAgg,
      invoicesPaidPrevAgg,
      statusAgg,
      topZipsAgg,
      serviceLeadsAgg,
      recentUsers,
      topPros,
    ] = await Promise.all([
      // Users by role
      D.collection('users').aggregate([
        { $group: { _id: '$role', count: { $sum: 1 } } },
      ]).toArray(),
      // New users in current vs previous period
      D.collection('users').aggregate([
        {
          $facet: {
            current: [
              { $match: { createdAt: { $gte: periodStart } } },
              { $group: { _id: '$role', count: { $sum: 1 } } },
            ],
            previous: [
              { $match: { createdAt: { $gte: prevPeriodStart, $lt: periodStart } } },
              { $group: { _id: null, count: { $sum: 1 } } },
            ],
          },
        },
      ]).toArray(),
      // Daily user signups by role
      D.collection('users').aggregate([
        { $match: { createdAt: { $gte: periodStart } } },
        {
          $group: {
            _id: {
              day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } },
              role: '$role',
            },
            count: { $sum: 1 },
          },
        },
      ]).toArray(),
      // Lead totals + previous
      D.collection('leads').aggregate([
        {
          $facet: {
            allTime: [{ $count: 'count' }],
            current: [{ $match: { createdAt: { $gte: periodStart } } }, { $count: 'count' }],
            previous: [{ $match: { createdAt: { $gte: prevPeriodStart, $lt: periodStart } } }, { $count: 'count' }],
          },
        },
      ]).toArray(),
      // Daily lead counts
      D.collection('leads').aggregate([
        { $match: { createdAt: { $gte: periodStart } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } },
            count: { $sum: 1 },
          },
        },
      ]).toArray(),
      // Invoice totals + revenue (all time)
      D.collection('invoices').aggregate([
        {
          $facet: {
            all: [{ $count: 'count' }],
            paid: [
              { $match: { status: 'paid' } },
              { $group: { _id: null, count: { $sum: 1 }, revenue: { $sum: '$total' } } },
            ],
            currentPeriod: [{ $match: { createdAt: { $gte: periodStart } } }, { $count: 'count' }],
          },
        },
      ]).toArray(),
      // Daily revenue (paid)
      D.collection('invoices').aggregate([
        { $match: { status: 'paid', paidAt: { $gte: periodStart } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$paidAt', timezone: 'UTC' } },
            revenue: { $sum: '$total' },
          },
        },
      ]).toArray(),
      // Previous-period paid revenue
      D.collection('invoices').aggregate([
        { $match: { status: 'paid', paidAt: { $gte: prevPeriodStart, $lt: periodStart } } },
        { $group: { _id: null, revenue: { $sum: '$total' } } },
      ]).toArray(),
      // Invoice status breakdown (all time)
      D.collection('invoices').aggregate([
        { $group: { _id: { $ifNull: ['$status', 'unpaid'] }, count: { $sum: 1 }, amount: { $sum: '$total' } } },
        { $project: { _id: 0, status: '$_id', count: 1, amount: { $round: ['$amount', 2] } } },
      ]).toArray(),
      // Top ZIPs (all-time leads)
      D.collection('leads').aggregate([
        { $match: { zip: { $exists: true, $ne: null } } },
        { $group: { _id: '$zip', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 8 },
        { $project: { _id: 0, zip: '$_id', count: 1 } },
      ]).toArray(),
      // Top services (current period leads)
      D.collection('leads').aggregate([
        { $match: { createdAt: { $gte: periodStart } } },
        { $group: { _id: '$serviceId', count: { $sum: 1 } } },
        { $lookup: { from: 'services', localField: '_id', foreignField: 'id', as: 'svc' } },
        { $unwind: { path: '$svc', preserveNullAndEmptyArrays: true } },
        { $project: { _id: 0, name: { $ifNull: ['$svc.name', 'Other'] }, slug: '$svc.slug', count: 1 } },
        { $sort: { count: -1 } },
        { $limit: 8 },
      ]).toArray(),
      // Recent users (sorted, limited at the DB)
      D.collection('users').find({}, { projection: { _id:0,id:1,name:1,email:1,role:1 } })
        .sort({ createdAt: -1 }).limit(8).toArray(),
      // Top pros (all profiles needed for homeProScore — small collection)
      D.collection('pro_profiles').find({}, { projection: { _id: 0 } })
        .sort({ hireCount: -1 }).limit(5).toArray(),
    ]);

    // Decode user role totals
    const roleCounts = { client: 0, pro: 0, admin: 0 };
    for (const r of userTotalsAgg) if (r._id) roleCounts[r._id] = r.count;
    const totalUsers = roleCounts.client + roleCounts.pro + roleCounts.admin;

    // Period new users
    const facet = userPeriodAgg[0] || { current: [], previous: [] };
    let newClients = 0, newPros = 0, newOther = 0;
    for (const r of facet.current) {
      if (r._id === 'client') newClients = r.count;
      else if (r._id === 'pro') newPros = r.count;
      else newOther += r.count;
    }
    const newUsers = newClients + newPros + newOther;
    const prevNewUsers = facet.previous[0]?.count || 0;

    // Daily user buckets
    const userDay = {};
    for (const r of userDailyAgg) {
      const k = r._id.day;
      userDay[k] = userDay[k] || { clients: 0, pros: 0 };
      if (r._id.role === 'client') userDay[k].clients += r.count;
      else if (r._id.role === 'pro') userDay[k].pros += r.count;
    }

    // Daily leads
    const leadsDay = {};
    for (const r of leadsDailyAgg) leadsDay[r._id] = r.count;
    // Daily revenue
    const revenueDay = {};
    for (const r of invoicesPaidDailyAgg) revenueDay[r._id] = round2(r.revenue || 0);

    // Time series
    const labelFmt = days <= 14 ? { weekday: 'short' } : { month: 'short', day: 'numeric' };
    const timeSeries = Array.from({ length: days }, (_, i) => {
      const day = new Date(periodStart.getTime() + i * 86400000);
      const k = day.toISOString().split('T')[0];
      const ud = userDay[k] || { clients: 0, pros: 0 };
      return {
        date: k,
        label: day.toLocaleDateString('en-US', labelFmt),
        clients: ud.clients,
        pros: ud.pros,
        signups: ud.clients + ud.pros,
        leads: leadsDay[k] || 0,
        revenue: revenueDay[k] || 0,
      };
    });

    // Lead totals
    const leadAllTime = leadsTotalsAgg[0]?.allTime?.[0]?.count || 0;
    const leadCurrent = leadsTotalsAgg[0]?.current?.[0]?.count || 0;
    const leadPrev = leadsTotalsAgg[0]?.previous?.[0]?.count || 0;

    // Invoice totals
    const invAllTime = invoicesTotalsAgg[0]?.all?.[0]?.count || 0;
    const invCurrent = invoicesTotalsAgg[0]?.currentPeriod?.[0]?.count || 0;
    const totalRevenue = round2(invoicesTotalsAgg[0]?.paid?.[0]?.revenue || 0);
    const periodRevenue = round2(Object.values(revenueDay).reduce((s, n) => s + n, 0));
    const prevRevenue = round2(invoicesPaidPrevAgg[0]?.revenue || 0);

    return json({
      range: { days, periodStart: periodStart.toISOString(), periodEnd: now.toISOString() },
      totals: {
        users: totalUsers,
        pros: roleCounts.pro,
        clients: roleCounts.client,
        leads: leadAllTime,
        invoices: invAllTime,
        revenue: totalRevenue,
      },
      period: {
        newUsers,
        newClients,
        newPros,
        leads: leadCurrent,
        invoices: invCurrent,
        revenue: periodRevenue,
      },
      deltas: {
        signups: pct(newUsers, prevNewUsers),
        leads: pct(leadCurrent, leadPrev),
        revenue: pct(periodRevenue, prevRevenue),
      },
      timeSeries,
      serviceLeads: serviceLeadsAgg,
      byRole: ['client', 'pro', 'admin'].map((role) => ({ role, count: roleCounts[role] })),
      byStatus: statusAgg,
      topZips: topZipsAgg,
      recentUsers: recentUsers.map(u=>({id:u.id,name:u.name,email:u.email,role:u.role})),
      topPros: topPros.map(p=>({id:p.id,avatarUrl:p.avatarUrl,businessName:p.businessName,hireCount:p.hireCount,homeProScore:homeProScore(p)})),
    });
  } catch (err) {
    return json({ error: 'Analytics unavailable' }, 500);
  }
}
