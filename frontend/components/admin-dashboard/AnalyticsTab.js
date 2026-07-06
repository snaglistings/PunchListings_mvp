import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, AreaChart, Area, LineChart, Line, PieChart, Pie, Cell, Legend, CartesianGrid } from 'recharts';
import { Users, Briefcase, TrendingUp, DollarSign, BarChart2, MapPin } from 'lucide-react';
import { RangePicker, KpiCard, CHART_COLORS } from '@/components/analytics/AnalyticsParts';

export default function AnalyticsTab({ analytics, analyticsDays, setAnalyticsDays }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold flex items-center gap-2"><BarChart2 className="h-4 w-4" /> Platform overview</h3>
          <p className="text-xs text-muted-foreground">Last {analyticsDays} days · vs previous {analyticsDays} days</p>
        </div>
        <RangePicker value={analyticsDays} onChange={setAnalyticsDays} />
      </div>
      {!analytics ? <Card className="p-6 text-sm text-muted-foreground">Loading…</Card> : (
        <>
          {/* KPI strip */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <KpiCard label="Signups" value={analytics.period?.newUsers || 0} delta={analytics.deltas?.signups} icon={Users} sub={`${analytics.period?.newClients || 0} clients · ${analytics.period?.newPros || 0} pros`} />
            <KpiCard label="New leads" value={analytics.period?.leads || 0} delta={analytics.deltas?.leads} icon={TrendingUp} />
            <KpiCard label="Revenue (paid)" value={`$${(analytics.period?.revenue || 0).toFixed(2)}`} delta={analytics.deltas?.revenue} icon={DollarSign} />
            <KpiCard label="Total pros" value={analytics.totals?.pros || 0} icon={Briefcase} />
            <KpiCard label="Total users" value={analytics.totals?.users || 0} icon={Users} sub={`${analytics.totals?.clients || 0} clients`} />
          </div>

          {/* Time series row */}
          <div className="grid lg:grid-cols-2 gap-4">
            <Card className="p-4 card-soft" data-testid="chart-signups-area">
              <div className="flex items-center justify-between mb-3">
                <div className="font-semibold">Signups (clients vs pros)</div>
                <Badge variant="outline" className="text-[10px]">Stacked daily</Badge>
              </div>
              <ResponsiveContainer width="100%" height={220}>
                <AreaChart data={analytics.timeSeries || []} margin={{ left: 0, right: 8, top: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="aClients" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={CHART_COLORS[0]} stopOpacity={0.6} /><stop offset="100%" stopColor={CHART_COLORS[0]} stopOpacity={0} /></linearGradient>
                    <linearGradient id="aPros" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={CHART_COLORS[1]} stopOpacity={0.6} /><stop offset="100%" stopColor={CHART_COLORS[1]} stopOpacity={0} /></linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={analyticsDays > 30 ? 'preserveStartEnd' : 0} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Area type="monotone" dataKey="clients" stackId="s" stroke={CHART_COLORS[0]} fill="url(#aClients)" />
                  <Area type="monotone" dataKey="pros" stackId="s" stroke={CHART_COLORS[1]} fill="url(#aPros)" />
                </AreaChart>
              </ResponsiveContainer>
            </Card>

            <Card className="p-4 card-soft" data-testid="chart-revenue-line">
              <div className="flex items-center justify-between mb-3">
                <div className="font-semibold">Platform revenue</div>
                <Badge variant="outline" className="text-[10px]">Daily $ paid</Badge>
              </div>
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={analytics.timeSeries || []} margin={{ left: 0, right: 8, top: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={analyticsDays > 30 ? 'preserveStartEnd' : 0} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v) => `$${Number(v).toFixed(2)}`} />
                  <Line type="monotone" dataKey="revenue" stroke={CHART_COLORS[2]} strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="leads" stroke={CHART_COLORS[3]} strokeWidth={2} dot={false} yAxisId={0} />
                </LineChart>
              </ResponsiveContainer>
            </Card>
          </div>

          {/* Service mix + role distribution + invoice status */}
          <div className="grid lg:grid-cols-3 gap-4">
            <Card className="p-4 card-soft" data-testid="chart-services">
              <div className="font-semibold mb-3">Leads by service</div>
              {(analytics.serviceLeads || []).length === 0 ? (
                <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">No leads yet</div>
              ) : (
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={(analytics.serviceLeads || []).slice(0, 8)} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis type="number" tick={{ fontSize: 10 }} allowDecimals={false} />
                    <YAxis dataKey="name" type="category" width={100} tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                      {(analytics.serviceLeads || []).slice(0, 8).map((entry, i) => <Cell key={entry.name || i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </Card>

            <Card className="p-4 card-soft" data-testid="chart-role-pie">
              <div className="font-semibold mb-3">User role distribution</div>
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie data={analytics.byRole || []} dataKey="count" nameKey="role" innerRadius={50} outerRadius={85} paddingAngle={2}>
                    {(analytics.byRole || []).map((entry, i) => <Cell key={entry.role || i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </Card>

            <Card className="p-4 card-soft" data-testid="chart-zips">
              <div className="font-semibold mb-3 flex items-center gap-1"><MapPin className="h-3.5 w-3.5" /> Top ZIPs by leads</div>
              {(analytics.topZips || []).length === 0 ? (
                <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground">No leads yet</div>
              ) : (
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={analytics.topZips || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="zip" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" fill={CHART_COLORS[4]} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </Card>
          </div>

          {/* Top pros + recent users */}
          <div className="grid md:grid-cols-2 gap-4">
            <Card className="p-4 card-soft">
              <div className="font-semibold mb-3">Top pros by hires</div>
              <div className="space-y-2">
                {(analytics.topPros || []).map((p, i) => (
                  <div key={p.id} className="flex items-center gap-3">
                    <span className="text-muted-foreground text-sm w-4">{i + 1}.</span>
                    <img src={p.avatarUrl} alt="" className="h-7 w-7 rounded-full object-cover" />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">{p.businessName}</div>
                      <div className="text-xs text-muted-foreground">{p.hireCount} hires &middot; Score {p.homeProScore}</div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
            <Card className="p-4 card-soft">
              <div className="font-semibold mb-3">Recent signups</div>
              <div className="space-y-2">
                {(analytics.recentUsers || []).map(u => (
                  <div key={u.id} className="flex items-center justify-between text-sm">
                    <div>
                      <div className="font-medium">{u.name}</div>
                      <div className="text-xs text-muted-foreground">{u.email}</div>
                    </div>
                    <Badge variant="secondary">{u.role}</Badge>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
