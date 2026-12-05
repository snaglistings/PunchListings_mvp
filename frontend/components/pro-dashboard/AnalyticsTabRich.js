'use client';

/**
 * Heavy analytics body — extracted from /pro/dashboard/page.js and loaded
 * lazily via `next/dynamic({ ssr: false })` so recharts (~180 kB) only ships
 * when the user actually opens the Analytics tab.
 *
 * Props:
 *   analytics       — analytics payload from /api/analytics/pro
 *   analyticsDays   — current range (passed to RangePicker)
 *   onChangeDays    — setter for analyticsDays
 */

import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, Legend, CartesianGrid } from 'recharts';
import { BarChart2, TrendingUp, FileText, Receipt, Coins, Star } from 'lucide-react';
import { RangePicker, KpiCard, FunnelView, CHART_COLORS } from '@/components/analytics/AnalyticsParts';

export default function ProAnalyticsRich({ analytics, analyticsDays, onChangeDays }) {
  return (
    <div data-testid="pro-analytics-rich">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="font-semibold flex items-center gap-2"><BarChart2 className="h-4 w-4" /> Performance</h3>
          <p className="text-xs text-muted-foreground">Last {analyticsDays} days · vs previous {analyticsDays} days</p>
        </div>
        <RangePicker value={analyticsDays} onChange={onChangeDays} />
      </div>

      {!analytics ? (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[1,2,3,4,5].map(i => (
            <Card key={i} className="p-4 animate-pulse"><div className="h-4 bg-muted rounded mb-2" /><div className="h-8 bg-muted rounded" /></Card>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <KpiCard label="Leads"      value={analytics.totals?.leads || 0}    delta={analytics.deltas?.leads}    icon={TrendingUp} href="/pro/dashboard?tab=leads" />
            <KpiCard label="Quotes"     value={analytics.totals?.quotes || 0}   delta={analytics.deltas?.quotes}   icon={FileText}   href="/pro/dashboard?tab=quotes" />
            <KpiCard label="Invoices"   value={analytics.totals?.invoices || 0} delta={analytics.deltas?.invoices} icon={Receipt}    href="/pro/dashboard?tab=invoices" />
            <KpiCard label="Revenue"    value={`$${(analytics.totals?.revenue || 0).toFixed(2)}`} delta={analytics.deltas?.revenue} icon={Coins} sub={`Avg invoice $${(analytics.totals?.avgInvoice || 0).toFixed(0)}`} href="/pro/payments" />
            <KpiCard label="Avg Rating" value={analytics.reviews?.avg?.toFixed?.(1) || '—'} icon={Star} sub={`${analytics.reviews?.count || 0} reviews`} href="/pro/dashboard?tab=reviews" />
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <Card className="p-4 card-soft" data-testid="chart-revenue-area">
              <div className="flex items-center justify-between mb-3">
                <div className="font-semibold">Revenue trend</div>
                <Badge variant="outline" className="text-[10px]">Daily paid revenue</Badge>
              </div>
              <ResponsiveContainer width="100%" height={220}>
                <AreaChart data={analytics.timeSeries || []} margin={{ left: 0, right: 8, top: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="proRev" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%"   stopColor={CHART_COLORS[0]} stopOpacity={0.4} />
                      <stop offset="100%" stopColor={CHART_COLORS[0]} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={analyticsDays > 30 ? 'preserveStartEnd' : 0} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v) => `$${Number(v).toFixed(2)}`} />
                  <Area type="monotone" dataKey="revenue" stroke={CHART_COLORS[0]} strokeWidth={2} fill="url(#proRev)" />
                </AreaChart>
              </ResponsiveContainer>
            </Card>

            <Card className="p-4 card-soft" data-testid="chart-leads-line">
              <div className="flex items-center justify-between mb-3">
                <div className="font-semibold">Lead → Quote → Invoice</div>
                <Badge variant="outline" className="text-[10px]">Daily counts</Badge>
              </div>
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={analytics.timeSeries || []} margin={{ left: 0, right: 8, top: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={analyticsDays > 30 ? 'preserveStartEnd' : 0} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Line type="monotone" dataKey="leads"    stroke={CHART_COLORS[0]} strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="quotes"   stroke={CHART_COLORS[1]} strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="invoices" stroke={CHART_COLORS[2]} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </Card>
          </div>

          <div className="grid lg:grid-cols-3 gap-4">
            <Card className="p-4 card-soft" data-testid="chart-funnel">
              <div className="font-semibold mb-3">Conversion funnel</div>
              <FunnelView stages={analytics.funnel || []} />
              <div className="mt-4 pt-3 border-t space-y-1 text-xs">
                <div className="flex justify-between"><span className="text-muted-foreground">Lead → Quote</span><span className="font-semibold">{analytics.conversion?.leadToQuote || 0}%</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Quote → Invoice</span><span className="font-semibold">{analytics.conversion?.quoteToInvoice || 0}%</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Invoice → Paid</span><span className="font-semibold">{analytics.conversion?.invoiceToPaid || 0}%</span></div>
              </div>
            </Card>

            <Card className="p-4 card-soft" data-testid="chart-by-service">
              <div className="font-semibold mb-3">Revenue by service</div>
              {(analytics.byService || []).length === 0 ? (
                <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">No paid invoices yet</div>
              ) : (
                <ResponsiveContainer width="100%" height={220}>
                  <PieChart>
                    <Pie data={analytics.byService} dataKey="revenue" nameKey="name" innerRadius={50} outerRadius={85} paddingAngle={2}>
                      {(analytics.byService || []).map((entry, i) => <Cell key={entry.name || i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                    </Pie>
                    <Tooltip formatter={(v) => `$${Number(v).toFixed(2)}`} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </Card>

            <Card className="p-4 card-soft" data-testid="chart-by-status">
              <div className="font-semibold mb-3">Invoice status</div>
              {(analytics.byStatus || []).length === 0 ? (
                <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">No invoices yet</div>
              ) : (
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={analytics.byStatus} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis type="number" tick={{ fontSize: 11 }} allowDecimals={false} />
                    <YAxis dataKey="status" type="category" width={70} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                      {(analytics.byStatus || []).map((row, i) => (
                        <Cell key={row.status || i} fill={row.status === 'paid' ? CHART_COLORS[2] : row.status === 'unpaid' ? CHART_COLORS[1] : CHART_COLORS[3]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
