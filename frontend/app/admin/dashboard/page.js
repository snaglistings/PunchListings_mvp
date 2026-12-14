'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { checkAdminSession } from '@/lib/admin-session-check.mjs';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Users, Briefcase, FileText, Receipt, Save, Shield, TrendingUp, RefreshCw, Check, X, BarChart2, DollarSign, MapPin } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, AreaChart, Area, LineChart, Line, PieChart, Pie, Cell, Legend, CartesianGrid } from 'recharts';
import { toast } from 'sonner';
import { useTheme, PALETTES } from '@/components/ThemeProvider';
import { RangePicker, KpiCard, CHART_COLORS } from '@/components/analytics/AnalyticsParts';
import CouponsTab from '@/components/admin-dashboard/CouponsTab';
import ModerationTab from '@/components/admin-dashboard/ModerationTab';
import UsersTab from '@/components/admin-dashboard/UsersTab';
import ServiceManagementTab from '@/components/admin-dashboard/ServiceManagementTab';
import SkillManagementTab from '@/components/admin-dashboard/SkillManagementTab';
import CreditAdminTab from '@/components/admin-dashboard/CreditAdminTab';
import BroadcastTab from '@/components/admin-dashboard/BroadcastTab';
import CmsTab from '@/components/admin-dashboard/CmsTab';
import LandingMediaTab from '@/components/admin-dashboard/LandingMediaTab';
import GuaranteesTab from '@/components/admin-dashboard/GuaranteesTab';
import ReferralReconciliationTab from '@/components/admin-dashboard/ReferralReconciliationTab';
import SystemStatusTab from '@/components/admin-dashboard/SystemStatusTab';
import PricingTab from '@/components/admin-dashboard/PricingTab';
import CreateLead from '@/components/admin-dashboard/CreateLead';
import GuaranteeBadges from '@/components/GuaranteeBadges';

export default function AdminDashboard() {
  const router = useRouter();
  const { setTheme, theme: currentTheme, refreshSettings } = useTheme();
  const [user, setUser] = useState(null);
  const [sessionCheckFailed, setSessionCheckFailed] = useState(false);
  const [sessionCheckAttempt, setSessionCheckAttempt] = useState(0);
  const [stats, setStats] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [allLeads, setAllLeads] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [disputes, setDisputes] = useState([]);
  const [form, setForm] = useState({ siteName: '', tagline: '', logoUrl: '', leadCost: 5, creditsPerMonth: 20, referrerBonus: 10, refereeBonus: 20, theme: 'blue-collar', headerLabels: { findPros: '', forPros: '', howItWorks: '' }, ctaLabel: '' });
  const [analyticsDays, setAnalyticsDays] = useState(30);

  useEffect(() => {
    if (user) loadAnalytics();
  }, [analyticsDays]);

  const loadAnalytics = async () => {
    const A = await fetch('/api/analytics/admin?days=' + analyticsDays).then(r => r.json());
    setAnalytics(A);
    if (A?.recentUsers) setAllUsers(A.recentUsers);
  };

  useEffect(() => {
    let cancelled = false;
    const verify = async () => {
      setSessionCheckFailed(false);
      const result = await checkAdminSession();
      if (cancelled) return;
      if (result.kind === 'unauthenticated') {
        localStorage.removeItem('pl_user');
        router.replace('/admin/login');
        return;
      }
      if (result.kind === 'unavailable') {
        setSessionCheckFailed(true);
        return;
      }
      localStorage.setItem('pl_user', JSON.stringify(result.user));
      setUser(result.user);
      loadAll();
    };
    verify();
    return () => { cancelled = true; };
  }, [router, sessionCheckAttempt]);

  const loadAll = async () => {
    const [s, st, A, L, D] = await Promise.all([
      fetch('/api/stats').then(r => r.json()),
      fetch('/api/settings').then(r => r.json()),
      fetch('/api/analytics/admin?days=' + analyticsDays).then(r => r.json()),
      fetch('/api/leads').then(r => r.json()),
      fetch('/api/disputes').then(r => r.json())
    ]);
    setStats(s);
    setAnalytics(A);
    setAllLeads(Array.isArray(L) ? L : []);
    setDisputes(Array.isArray(D) ? D : []);
    if (A?.recentUsers) setAllUsers(A.recentUsers);
    if (st) setForm({ siteName: st.siteName || '', tagline: st.tagline || '', logoUrl: st.logoUrl || '', leadCost: st.leadCost || 5, creditsPerMonth: st.creditsPerMonth || 20, referrerBonus: st.referrerBonus ?? 10, refereeBonus: st.refereeBonus ?? 20, theme: st.theme || 'blue-collar', headerLabels: st.headerLabels || { findPros: '', forPros: '', howItWorks: '' }, ctaLabel: st.ctaLabel || '' });
  };

  const save = async () => {
    const res = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
    if (!res.ok) { toast.error('failed'); return; }
    toast.success('Settings saved');
    refreshSettings();
  };

  const reseed = async () => {
    await fetch('/api/seed', { method: 'POST' });
    toast.success('Database reseeded');
    loadAll();
  };

  const updateDispute = async (id, status, resolution) => {
    await fetch('/api/disputes/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, resolution }) });
    toast.success('Help request updated');
    loadAll();
  };

  if (!user && sessionCheckFailed) {
    return (
      <main className="mx-auto max-w-xl p-10 text-center" role="alert">
        <h1 className="text-xl font-semibold">Admin dashboard temporarily unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          We could not verify your admin session. Check your connection and try again.
        </p>
        <Button
          className="mt-5"
          onClick={() => setSessionCheckAttempt((attempt) => attempt + 1)}
        >
          Retry session check
        </Button>
      </main>
    );
  }
  if (!user) return <div className="p-10 text-center" role="status">Checking your admin session…</div>;

  return (
    <div className="min-h-screen">
      <Header />
      <div className="container mx-auto px-4 py-8 max-w-7xl">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h1 className="text-2xl font-bold">Admin Dashboard</h1>
            <p className="text-sm text-muted-foreground">Site administration &amp; analytics</p>
          </div>
          <Button variant="outline" size="sm" onClick={reseed}><RefreshCw className="h-4 w-4 mr-2" />Reseed DB</Button>
        </div>

        {/* Stats strip */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
          {[
            { i: Users, t: stats?.users ?? '—', s: 'Users' },
            { i: Briefcase, t: stats?.pros ?? '—', s: 'Pros' },
            { i: TrendingUp, t: stats?.leads ?? '—', s: 'Leads' },
            { i: FileText, t: stats?.quotes ?? '—', s: 'Quotes' },
            { i: Receipt, t: stats?.invoices ?? '—', s: 'Invoices' }
          ].map((c) => (
            <Card key={c.s} className="p-4 card-soft">
              <c.i className="h-4 w-4 mb-1 text-primary" />
              <div className="text-2xl font-bold">{c.t}</div>
              <div className="text-xs text-muted-foreground">{c.s}</div>
            </Card>
          ))}
        </div>

        <Tabs defaultValue="analytics">
          <TabsList className="flex-wrap h-auto">
            <TabsTrigger value="analytics">Analytics</TabsTrigger>
            {user.role==='admin' && <TabsTrigger value="system-status">System Status</TabsTrigger>}
            {user.role==='admin' && <TabsTrigger value="referral-reconciliation">Referral Reconciliation</TabsTrigger>}
            <TabsTrigger value="branding">Branding</TabsTrigger>
            <TabsTrigger value="theme">Theme</TabsTrigger>
            <TabsTrigger value="services" data-testid="admin-tab-services">Services</TabsTrigger>
            <TabsTrigger value="skills" data-testid="admin-tab-skills">Skills</TabsTrigger>
            <TabsTrigger value="leads">All Leads</TabsTrigger>
            <TabsTrigger value="users">Users</TabsTrigger>
            <TabsTrigger value="credits" data-testid="admin-tab-credits">Credits</TabsTrigger>
            <TabsTrigger value="guarantees" data-testid="admin-tab-guarantees">Guarantees</TabsTrigger>
            <TabsTrigger value="pricing" data-testid="admin-tab-pricing">Pricing</TabsTrigger>
            <TabsTrigger value="broadcast" data-testid="admin-tab-broadcast">Broadcast</TabsTrigger>
            <TabsTrigger value="cms" data-testid="admin-tab-cms">CMS</TabsTrigger>
            {['admin', 'subAdmin'].includes(user?.role) && (
              <TabsTrigger value="landing-media" data-testid="admin-tab-landing-media">Landing Media</TabsTrigger>
            )}
            <TabsTrigger value="disputes" data-testid="admin-tab-moderation">Help <Badge variant="secondary" className="ml-1">{disputes.filter(d => d.status === 'open').length}</Badge></TabsTrigger>
            <TabsTrigger value="coupons" data-testid="admin-tab-coupons">Coupons</TabsTrigger>
          </TabsList>

          {user.role==='admin' && <TabsContent value="system-status" className="mt-4"><SystemStatusTab /></TabsContent>}
          {user.role==='admin' && <TabsContent value="referral-reconciliation" className="mt-4"><ReferralReconciliationTab /></TabsContent>}
          {/* ANALYTICS */}
          <TabsContent value="analytics" className="mt-4 space-y-4" data-testid="admin-analytics">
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
          </TabsContent>

          {/* BRANDING */}
          <TabsContent value="branding" className="mt-4">
            <Card className="p-5 card-soft space-y-3">
              <div className="grid md:grid-cols-2 gap-4">
                <div><Label>Site name</Label><Input value={form.siteName} onChange={e => setForm({ ...form, siteName: e.target.value })} /></div>
                <div><Label>Logo URL</Label><Input value={form.logoUrl} onChange={e => setForm({ ...form, logoUrl: e.target.value })} placeholder="https://…" /></div>
                <div className="md:col-span-2"><Label>Tagline / hero subtitle</Label><Input value={form.tagline} onChange={e => setForm({ ...form, tagline: e.target.value })} /></div>
                <div><Label>Header: "Find Pros" label</Label><Input value={form.headerLabels.findPros} onChange={e => setForm({ ...form, headerLabels: { ...form.headerLabels, findPros: e.target.value } })} /></div>
                <div><Label>Header: "For Pros" label</Label><Input value={form.headerLabels.forPros} onChange={e => setForm({ ...form, headerLabels: { ...form.headerLabels, forPros: e.target.value } })} /></div>
                <div><Label>Header: "How It Works" label</Label><Input value={form.headerLabels.howItWorks} onChange={e => setForm({ ...form, headerLabels: { ...form.headerLabels, howItWorks: e.target.value } })} /></div>
                <div><Label>Primary CTA label</Label><Input value={form.ctaLabel} onChange={e => setForm({ ...form, ctaLabel: e.target.value })} /></div>
                <div><Label>Lead cost (credits)</Label><Input type="number" value={form.leadCost} onChange={e => setForm({ ...form, leadCost: parseInt(e.target.value) || 0 })} /></div>
                <div><Label>Credits/month</Label><Input type="number" value={form.creditsPerMonth} onChange={e => setForm({ ...form, creditsPerMonth: parseInt(e.target.value) || 0 })} /></div>
                <div><Label>Referrer bonus (credits)</Label><Input type="number" min="0" value={form.referrerBonus} onChange={e => setForm({ ...form, referrerBonus: parseInt(e.target.value) || 0 })} data-testid="admin-referrer-bonus" /></div>
                <div><Label>Referee bonus (credits)</Label><Input type="number" min="0" value={form.refereeBonus} onChange={e => setForm({ ...form, refereeBonus: parseInt(e.target.value) || 0 })} data-testid="admin-referee-bonus" /></div>
              </div>
              <Button onClick={save} className="btn-primary"><Save className="h-4 w-4 mr-2" />Save settings</Button>
            </Card>
          </TabsContent>

          {/* THEME */}
          <TabsContent value="theme" className="mt-4">
            <Card className="p-5 card-soft">
              <p className="text-sm text-muted-foreground mb-4">Pick a global theme palette. Click to preview live; save to persist as default.</p>
              <div className="grid md:grid-cols-2 gap-3">
                {PALETTES.map(p => (
                  <button key={p.id} onClick={() => { setTheme(p.id); setForm({ ...form, theme: p.id }); }} className={`text-left p-4 rounded-2xl border-2 transition-all ${form.theme === p.id ? 'border-primary shadow-md' : 'border-border'}`}>
                    <div className="font-semibold mb-2">{p.name}</div>
                    <div className="flex gap-1">{p.swatches.map(s => <div key={s} className="flex-1 h-10 rounded-md" style={{ background: s }} />)}</div>
                  </button>
                ))}
              </div>
              <Button onClick={save} className="btn-primary mt-4"><Save className="h-4 w-4 mr-2" />Save as site default</Button>
            </Card>
          </TabsContent>

          {/* ALL LEADS */}
          <TabsContent value="leads" className="mt-4">
            <CreateLead onCreated={lead=>setAllLeads(old=>[lead,...old])}/>
            <Card className="p-5 card-soft">
              <h3 className="font-semibold mb-3">All leads ({allLeads.length})</h3>
              <div className="space-y-2 max-h-[500px] overflow-auto">
                {allLeads.map(l => (
                  <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 text-sm p-3 border rounded-xl">
                    <div className="min-w-0">
                      <div className="font-medium">{l.name}</div>
                      <div className="text-xs text-muted-foreground">{l.service?.name || l.serviceSlug} &middot; ZIP {l.zip} &middot; {l.budget}</div>
                      <div className="text-xs text-muted-foreground">{l.email} &middot; {l.phone}</div>
                      <div className="mt-1">
                        <GuaranteeBadges
                          leadType={l.leadType}
                          intentScore={l.intentScore}
                          verifiedEmail={l.verifiedEmail}
                          verifiedPhone={l.verifiedPhone}
                          maxBuyers={l.maxUnlocks}
                          unlockCount={l.unlockCount}
                          compact
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={l.status === 'new' ? 'default' : 'secondary'}>{l.status}</Badge>
                      <span className="text-xs text-muted-foreground">{new Date(l.createdAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </TabsContent>

          {/* USERS */}
          <TabsContent value="users" className="mt-4" data-testid="admin-users">
            <UsersTab adminId={user?.id} canViewPhoneDiagnostics={user?.role === 'admin'} />
          </TabsContent>

          {/* MODERATION */}
          <TabsContent value="disputes" className="mt-4" data-testid="admin-moderation">
            <ModerationTab adminId={user?.id} />
          </TabsContent>

          {/* COUPONS */}
          <TabsContent value="coupons" className="mt-4" data-testid="admin-coupons">
            <CouponsTab adminId={user?.id} />
          </TabsContent>

          {/* SERVICES */}
          <TabsContent value="services" className="mt-4" data-testid="admin-services">
            <ServiceManagementTab adminId={user?.id} />
          </TabsContent>

          <TabsContent value="skills" className="mt-4" data-testid="admin-skills">
            <SkillManagementTab adminId={user?.id} />
          </TabsContent>

          {/* CREDITS ADMIN */}
          <TabsContent value="credits" className="mt-4" data-testid="admin-credits">
            <CreditAdminTab adminId={user?.id} />
          </TabsContent>

          {/* GUARANTEES */}
          <TabsContent value="guarantees" className="mt-4" data-testid="admin-guarantees">
            <GuaranteesTab adminId={user?.id} />
          </TabsContent>

          {/* PRICING */}
          <TabsContent value="pricing" className="mt-4" data-testid="admin-pricing">
            <PricingTab adminId={user?.id} />
          </TabsContent>

          {/* BROADCAST */}
          <TabsContent value="broadcast" className="mt-4" data-testid="admin-broadcast">
            <BroadcastTab adminId={user?.id} />
          </TabsContent>

          {/* CMS */}
          <TabsContent value="cms" className="mt-4" data-testid="admin-cms">
            <CmsTab adminId={user?.id} />
          </TabsContent>
          <TabsContent value="landing-media" className="mt-4">
            <LandingMediaTab />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
