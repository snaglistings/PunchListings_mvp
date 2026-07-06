'use client';

import { useEffect, useMemo, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import Header from '@/components/Header';
import ScheduleCalendar from '@/components/ScheduleCalendar';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Eye, FileText, Receipt, Coins, Star, Phone, Mail, MapPin, Plus, Trash2, ArrowRight, CheckCircle2, Lock, Calendar, MessageSquare, BarChart2, User, Shield, Clock, TrendingUp, Zap, Edit2, Save, X, Send, Flame, Sparkles, Download, Repeat, Layers, Pause, Play, FileStack, Camera, ImagePlus, ExternalLink } from 'lucide-react';
import { ZIPS } from '@/lib/zips';
import { toast } from 'sonner';
import { downloadDocPdf } from '@/lib/pdf';
import ShareButton from '@/components/ShareButton';
import EstimateDialog from '@/components/pro-dashboard/EstimateDialog';
import TemplateDialog from '@/components/pro-dashboard/TemplateDialog';
import RecurringDialog from '@/components/pro-dashboard/RecurringDialog';
import BatchInvoiceDialog from '@/components/pro-dashboard/BatchInvoiceDialog';
import GoogleReviewsImporter from '@/components/pro-dashboard/GoogleReviewsImporter';
import AddSlotForm from '@/components/pro-dashboard/AddSlotForm';
import AutoMatchSettings from '@/components/pro-dashboard/AutoMatchSettings';
import AddressAutocomplete from '@/components/AddressAutocomplete';
import LeadMapSnippet from '@/components/LeadMapSnippet';
import ProMapTab from '@/components/ProMapTab';
import CategorySkillsEditor from '@/components/pro-dashboard/CategorySkillsEditor';
import ReferralCard from '@/components/pro-dashboard/ReferralCard';
import GamificationStrip from '@/components/pro-dashboard/GamificationStrip';
import Link from 'next/link';
import QuotesTab from '@/components/pro-dashboard/QuotesTab';
import InvoicesTab from '@/components/pro-dashboard/InvoicesTab';
import GuaranteeBadges from '@/components/GuaranteeBadges';
import ProGuaranteesTab from '@/components/pro-dashboard/GuaranteesTab';

// Heavy analytics (recharts ~180 kB) — lazy-loaded only when the user
// switches to the Analytics tab. ssr:false because charts don't help SEO and
// recharts uses ResizeObserver which is undefined during SSR.
const ProAnalyticsRich = dynamic(
  () => import('@/components/pro-dashboard/AnalyticsTabRich'),
  {
    ssr: false,
    loading: () => (
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3" data-testid="analytics-skeleton">
        {[1,2,3,4,5].map(i => (
          <Card key={i} className="p-4 animate-pulse"><div className="h-4 bg-muted rounded mb-2" /><div className="h-8 bg-muted rounded" /></Card>
        ))}
      </div>
    ),
  }
);

export default function ProDashboard() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [leads, setLeads] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [services, setServices] = useState([]);
  const [estimateLead, setEstimateLead] = useState(null);
  const [tab, setTab] = useState('leads');
  const [analytics, setAnalytics] = useState(null);
  const [slots, setSlots] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [chatRooms, setChatRooms] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [profileEdit, setProfileEdit] = useState(false);
  const [profileForm, setProfileForm] = useState({});
  const [templates, setTemplates] = useState([]);
  const [recurring, setRecurring] = useState([]);
  const [batchOpen, setBatchOpen] = useState(false);
  const [recurringOpen, setRecurringOpen] = useState(false);
  const [recurringEditing, setRecurringEditing] = useState(null);
  const [tplOpen, setTplOpen] = useState(false);
  const [tplEditing, setTplEditing] = useState(null);
  const [analyticsDays, setAnalyticsDays] = useState(30);
  // Auto-recharge prefs — drives the low-balance halo on the credits chip
  const [autoRecharge, setAutoRecharge] = useState({ enabled: false, threshold: 5 });
  const [creditTxns, setCreditTxns] = useState([]);
  const [boostData, setBoostData] = useState(null);
  const [notes, setNotes] = useState([]);
  const [liveLeadPulse, setLiveLeadPulse] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [photoLightbox, setPhotoLightbox] = useState(null); // src string
  const [previewLead, setPreviewLead] = useState(null); // lead object for preview dialog

  useEffect(() => {
    const u = JSON.parse(localStorage.getItem('pl_user') || 'null');
    const p = JSON.parse(localStorage.getItem('pl_profile') || 'null');
    if (!u || u.role !== 'pro') { router.push('/pro/login'); return; }
    setUser(u); setProfile(p);
    if (p) setProfileForm({
      bio: p.bio || '',
      hourlyRate: p.hourlyRate || 75,
      avatarUrl: p.avatarUrl || '',
      categoryId: p.categoryId || null,
      skillIds: Array.isArray(p.skillIds) ? p.skillIds : [],
    });
    refresh(p, u);
    fetch('/api/services').then(r => r.json()).then(setServices);
    // Auto-recharge prefs for the low-balance halo
    if (p?.id) {
      fetch('/api/credits/auto-recharge?proId=' + p.id)
        .then(r => r.ok ? r.json() : null)
        .then(d => { if (d) setAutoRecharge(d); })
        .catch(() => {});
      // Boost status
      fetch('/api/pro/boost?proId=' + p.id).then(r => r.json()).then(setBoostData).catch(() => {});
      // Quick notes preview
      fetch('/api/pro/notes?proId=' + p.id).then(r => r.json()).then(d => setNotes(Array.isArray(d) ? d : [])).catch(() => {});
    }
    // Read tab from URL
    if (typeof window !== 'undefined') {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (t) setTab(t);
    }
  }, []);

  // ── SSE live lead stream ───────────────────────────────────────────
  useEffect(() => {
    if (!profile?.id) return;
    let es;
    try {
      es = new EventSource(`/api/leads/stream?proId=${profile.id}`);
      es.onopen = () => setLiveConnected(true);
      es.onerror = () => setLiveConnected(false);
      es.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          if (data.type === 'lead_new' || data.type === 'lead_assigned') {
            setLiveLeadPulse(true);
            const svcLabel = data.lead?.serviceSlug || data.lead?.service?.name || 'Service';
            toast.success(data.type === 'lead_assigned' ? 'Auto-matched lead!' : 'New lead in your area!', {
              description: `${svcLabel} · ZIP ${data.lead?.zip || ''}`,
              action: { label: 'View', onClick: () => { setTab('leads'); setLiveLeadPulse(false); } },
            });
            // Refresh leads list
            fetch('/api/leads').then(r => r.json()).then(d => {
              if (Array.isArray(d)) setLeads(d);
            }).catch(() => {});
          }
        } catch (_) {}
      };
    } catch (_) {}
    return () => { try { es?.close(); } catch (_) {} setLiveConnected(false); };
  }, [profile?.id]);

  const refresh = useCallback(async (p, u) => {
    const proId = p?.id || profile?.id;
    const userId = u?.id || user?.id;
    if (!proId) return;
    const [L, Q, I, A, Sl, Ap, Rooms, Revs, Tpl, Rec, Txn] = await Promise.all([
      fetch('/api/leads').then(r => r.json()),
      fetch('/api/quotes?proId=' + proId).then(r => r.json()),
      fetch('/api/invoices?proId=' + proId).then(r => r.json()),
      fetch('/api/analytics/pro?proId=' + proId + '&days=' + analyticsDays).then(r => r.json()),
      fetch('/api/schedule/slots?proId=' + proId).then(r => r.json()),
      fetch('/api/schedule/appointments?proId=' + proId).then(r => r.json()),
      fetch('/api/chat/rooms?userId=' + userId).then(r => r.json()),
      fetch('/api/reviews?proId=' + proId).then(r => r.json()),
      fetch('/api/estimate-templates?proId=' + proId).then(r => r.json()),
      fetch('/api/recurring-invoices?proId=' + proId).then(r => r.json()),
      fetch('/api/credits/history?proId=' + proId).then(r => r.json()).catch(() => []),
    ]);
    setLeads(Array.isArray(L) ? L : []);
    setQuotes(Array.isArray(Q) ? Q : []);
    setInvoices(Array.isArray(I) ? I : []);
    setAnalytics(A);
    setSlots(Array.isArray(Sl) ? Sl : []);
    setAppointments(Array.isArray(Ap) ? Ap : []);
    setChatRooms(Array.isArray(Rooms) ? Rooms : []);
    setReviews(Array.isArray(Revs) ? Revs : []);
    setTemplates(Array.isArray(Tpl) ? Tpl : []);
    setRecurring(Array.isArray(Rec) ? Rec : []);
    setCreditTxns(Array.isArray(Txn) ? Txn : []);
    const rPro = await fetch('/api/pros/' + proId);
    if (rPro.ok) {
      const np = await rPro.json();
      setProfile(np);
      localStorage.setItem('pl_profile', JSON.stringify(np));
    }
  }, [profile, user, analyticsDays]);

  const reveal = async (lead) => {
    const res = await fetch('/api/leads/' + lead.id + '/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proId: profile.id }) });
    const data = await res.json();
    if (!res.ok) { toast.error(data.error || 'failed'); return; }
    toast.success('Contact revealed!');
    refresh(profile, user);
  };

  const saveProfile = async () => {
    const { categoryId, skillIds, ...basics } = profileForm;

    // 1) Save basic profile fields (bio, hourlyRate, avatarUrl, ...)
    const res = await fetch('/api/pros/' + profile.id, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(basics),
    });
    if (!res.ok) { toast.error('Failed to save'); return; }
    let data = await res.json();
    let nextPro = data.pro;

    // 2) Save category + skills via PATCH (validates IDs server-side, syncs pro_skills)
    const currentCatId   = profile.categoryId || null;
    const currentSkillIds = Array.isArray(profile.skillIds) ? profile.skillIds : [];
    const skillsChanged =
      currentSkillIds.length !== skillIds.length ||
      currentSkillIds.some(id => !skillIds.includes(id));
    if (categoryId !== currentCatId || skillsChanged) {
      const r2 = await fetch('/api/pros/' + profile.id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categoryId, skillIds }),
      });
      if (!r2.ok) {
        const err = await r2.json().catch(() => ({}));
        toast.error(err.error || 'Failed to save category/skills');
        return;
      }
      const patchData = await r2.json();
      nextPro = patchData.pro;
    }

    setProfile(nextPro);
    localStorage.setItem('pl_profile', JSON.stringify(nextPro));
    setProfileEdit(false);
    toast.success('Profile updated');
  };

  const updateApptStatus = async (id, status) => {
    const res = await fetch('/api/schedule/appointments/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) });
    if (res.ok) { toast.success(`Appointment ${status}`); refresh(profile, user); }
    else toast.error('Failed');
  };

  const addSlot = async (date, startTime, endTime) => {
    const res = await fetch('/api/schedule/slots', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proId: profile.id, date, startTime, endTime }) });
    if (res.ok) { toast.success('Slot added'); refresh(profile, user); }
    else toast.error('Failed');
  };

  const removeSlot = async (slotId) => {
    await fetch('/api/schedule/slots/' + slotId, { method: 'DELETE' });
    refresh(profile, user);
  };

  // Memoise the unread-messages count so the header badge doesn't recompute
  // on every keystroke / state tick (chatRooms can be large).
  const unreadMsgs = useMemo(() => chatRooms.filter((r) => r.unreadCount > 0).length, [chatRooms]);
  // Rating histogram for the Reviews tab — only recompute when reviews change.
  const reviewBuckets = useMemo(() => {
    const buckets = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    reviews.forEach((r) => { if (buckets[r.rating] !== undefined) buckets[r.rating]++; });
    return buckets;
  }, [reviews]);

  if (!user || !profile) return (
    <div className="min-h-screen">
      <Header variant="pro" />
      <div className="container mx-auto px-4 py-16">
        <div className="grid md:grid-cols-3 gap-4">
          {[1,2,3].map(i => <Card key={i} className="p-6 animate-pulse"><div className="h-4 bg-muted rounded mb-3 w-3/4" /><div className="h-8 bg-muted rounded" /></Card>)}
        </div>
      </div>
    </div>
  );

  const score = profile.homeProScore || 0;
  const scoreColor = score >= 80 ? '#16a34a' : score >= 60 ? 'hsl(var(--primary))' : '#d97706';
  // Low-balance halo: amber ring when balance dips under the auto-recharge threshold
  // (or under 5 — the default lead cost — when the pro hasn't opted into auto-recharge).
  const lowThreshold = autoRecharge.enabled ? (autoRecharge.threshold || 5) : 5;
  const isLowBalance = (profile.credits || 0) < lowThreshold;

  return (
    <div className="min-h-screen">
      <Header variant="pro" />
      <div className="container mx-auto px-4 py-6 max-w-7xl">

        {/* Profile strip */}
        <Card className="p-4 card-soft mb-5">
          <div className="flex flex-wrap items-center gap-4">
            <div className="relative">
              <img src={profile.avatarUrl} alt="" className="h-16 w-16 rounded-2xl object-cover" />
              {score >= 80 && <div className="absolute -bottom-1 -right-1 h-5 w-5 rounded-full bg-green-500 flex items-center justify-center"><CheckCircle2 className="h-3 w-3 text-white" /></div>}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-bold">{profile.businessName}</h1>
                {(profile.badges || []).map(b => <Badge key={b} variant="secondary">{b}</Badge>)}
                {profile.verifiedPhone && <Badge variant="outline" className="text-green-600 border-green-300"><Shield className="h-3 w-3 mr-1" />Verified</Badge>}
              </div>
              <div className="text-sm text-muted-foreground flex flex-wrap items-center gap-3 mt-1">
                <span className="flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" />{profile.rating?.toFixed?.(1) || '—'} &middot; {profile.reviewsCount} reviews</span>
                <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{profile.zip}</span>
                <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{profile.responseHours}h response</span>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Card
                className="p-3 px-4 bg-muted/40 border-0 text-center cursor-pointer hover:ring-1 hover:ring-primary/30 transition-all"
                onClick={() => router.push('/pro/score')}
                data-testid="score-chip"
              >
                <div className="text-xs text-muted-foreground mb-1">Home Pro Score™</div>
                <div className="text-2xl font-black" style={{ color: scoreColor }}>{score}</div>
                <Progress value={score} className="h-1.5 mt-1 w-20" />
              </Card>
              {/* Boost chip */}
              {boostData && (
                <Card className={`p-3 px-4 border-0 text-center ${boostData.active ? 'bg-orange-50 dark:bg-orange-950/30' : 'bg-muted/40'}`} data-testid="boost-chip">
                  <div className="text-xs text-muted-foreground mb-1 flex items-center gap-1 justify-center">
                    <Flame className={`h-3 w-3 ${boostData.active ? 'text-orange-500' : ''}`} />Boost
                  </div>
                  {boostData.active ? (
                    <>
                      <div className="text-sm font-bold text-orange-600 dark:text-orange-400">Active</div>
                      <div className="text-[10px] text-muted-foreground mt-0.5">
                        until {new Date(boostData.boost.expiresAt).toLocaleDateString()}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-sm font-medium">{boostData.cost} credits</div>
                      <Button size="sm" variant="link" className="p-0 h-auto text-xs"
                        onClick={async () => {
                          const res = await fetch('/api/pro/boost', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proId: profile.id }) });
                          const d = await res.json();
                          if (!res.ok) { toast.error(d.error || 'Boost failed'); return; }
                          toast.success('Profile boosted for 7 days!');
                          setBoostData(d);
                          refresh(profile, user);
                        }}
                        data-testid="boost-activate-btn"
                      >Activate</Button>
                    </>
                  )}
                </Card>
              )}
              <Card
                data-testid="credits-chip"
                className={`relative p-3 px-4 border-0 text-center transition-all ${
                  isLowBalance
                    ? 'bg-amber-50 dark:bg-amber-950/40 ring-2 ring-amber-400/70 shadow-[0_0_0_4px_rgba(251,191,36,0.15)]'
                    : 'bg-muted/40'
                }`}
              >
                {isLowBalance && (
                  <span
                    className="absolute -top-1.5 -right-1.5 inline-flex h-2.5 w-2.5"
                    aria-hidden="true"
                  >
                    <span className="absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75 animate-ping" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-500" />
                  </span>
                )}
                <div className="text-xs text-muted-foreground mb-1">Credits</div>
                <div
                  className={`font-bold text-2xl ${isLowBalance ? 'text-amber-600 dark:text-amber-400' : ''}`}
                  data-testid="credits-balance"
                >
                  {profile.credits}
                </div>
                <Button
                  size="sm"
                  variant="link"
                  className={`p-0 h-auto text-xs ${isLowBalance ? 'text-amber-700 dark:text-amber-300 font-semibold' : ''}`}
                  onClick={() => router.push('/pro/wallet')}
                  data-testid="credits-buy-link"
                >
                  {isLowBalance ? (autoRecharge.enabled ? 'Auto-recharge soon' : 'Top up now') : 'Buy more'}
                </Button>
                <Button
                  size="sm"
                  variant="link"
                  className="p-0 h-auto text-[10px] text-muted-foreground hover:text-foreground"
                  onClick={() => router.push('/pro/payments')}
                  data-testid="payments-history-link"
                >
                  History →
                </Button>
              </Card>
            </div>
          </div>
        </Card>

        {/* Quick links row — Activity, Notes, Projects, Score, Leads Filter */}
        <div className="flex flex-wrap gap-2 text-xs">
          <Button size="sm" variant="outline" onClick={() => router.push('/pro/activity')} data-testid="quick-link-activity">
            Activity
          </Button>
          <Button size="sm" variant="outline" onClick={() => router.push('/pro/notes')} data-testid="quick-link-notes">
            Notes {notes.length > 0 && <Badge variant="secondary" className="ml-1">{notes.length}</Badge>}
          </Button>
          <Button size="sm" variant="outline" onClick={() => router.push('/pro/projects')} data-testid="quick-link-projects">
            Projects
          </Button>
          <Button size="sm" variant="outline" onClick={() => router.push('/pro/score')} data-testid="quick-link-score">
            Score detail
          </Button>
          <Button size="sm" variant="outline" onClick={() => router.push('/pro/leads-filter')} data-testid="quick-link-leads-filter">
            Leads filter
          </Button>
          <Button size="sm" variant="outline" onClick={() => router.push('/pro/templates')} data-testid="quick-link-templates">
            Templates
          </Button>
        </div>

        <Tabs value={tab} onValueChange={setTab}>
          {/* Scrollable tabs — mobile friendly */}
          <div className="overflow-x-auto pb-1 -mx-1 px-1">
            <TabsList className="inline-flex h-10 min-w-max gap-1">
              <TabsTrigger value="leads" className="whitespace-nowrap" onClick={() => setLiveLeadPulse(false)}>
                <span className="flex items-center gap-1.5">
                  Leads
                  {liveConnected && (
                    <span className="relative flex h-2 w-2" title="Live feed connected">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
                    </span>
                  )}
                  {liveLeadPulse && (
                    <span className="relative flex h-2 w-2" title="New lead!">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500" />
                    </span>
                  )}
                  {leads.length > 0 && <Badge variant="secondary" className="ml-0.5">{leads.length}</Badge>}
                </span>
              </TabsTrigger>
              <TabsTrigger value="quotes" className="whitespace-nowrap">
                Quotes {quotes.length > 0 && <Badge variant="secondary" className="ml-1">{quotes.length}</Badge>}
              </TabsTrigger>
              <TabsTrigger value="invoices" className="whitespace-nowrap">
                Invoices {invoices.length > 0 && <Badge variant="secondary" className="ml-1">{invoices.length}</Badge>}
              </TabsTrigger>
              <TabsTrigger value="guarantees" className="whitespace-nowrap" data-testid="tab-guarantees">
                Guarantees
              </TabsTrigger>
              <TabsTrigger value="recurring" className="whitespace-nowrap" data-testid="tab-recurring">
                Recurring {recurring.length > 0 && <Badge variant="secondary" className="ml-1">{recurring.length}</Badge>}
              </TabsTrigger>
              <TabsTrigger value="templates" className="whitespace-nowrap" data-testid="tab-templates">
                Templates {templates.length > 0 && <Badge variant="secondary" className="ml-1">{templates.length}</Badge>}
              </TabsTrigger>
              <TabsTrigger value="chat" className="whitespace-nowrap">
                Messages {unreadMsgs > 0 && <Badge className="ml-1 bg-primary">{unreadMsgs}</Badge>}
              </TabsTrigger>
              <TabsTrigger value="schedule" className="whitespace-nowrap">Schedule</TabsTrigger>
              <TabsTrigger value="map" className="whitespace-nowrap" data-testid="tab-map">Map</TabsTrigger>
              <TabsTrigger value="reviews" className="whitespace-nowrap">
                Reviews {reviews.length > 0 && <Badge variant="secondary" className="ml-1">{reviews.length}</Badge>}
              </TabsTrigger>
              <TabsTrigger value="analytics" className="whitespace-nowrap">Analytics</TabsTrigger>
              <TabsTrigger value="profile" className="whitespace-nowrap">Profile</TabsTrigger>
            </TabsList>
          </div>

          {/* LEADS */}
          <TabsContent value="leads" className="mt-4 space-y-3">
            {/* Gamification strip — streak, achievements, auto-match sparkline */}
            <GamificationStrip
              pro={profile}
              transactions={creditTxns}
              leads={leads}
            />

            {leads.length === 0 ? (
              <Card className="p-12 text-center">
                <Sparkles className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
                <p className="font-medium">No leads yet</p>
                <p className="text-sm text-muted-foreground mt-1">New client leads will appear here. Make sure your services and ZIP are set in your profile.</p>
              </Card>
            ) : (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
                {leads.map(l => {
                  const revealed = (l.revealedBy || []).includes(profile.id);
                  const ageHrs = (Date.now() - new Date(l.createdAt).getTime()) / 3600000;
                  const isHot = ageHrs < 2;
                  const isWarm = ageHrs < 12;
                  return (
                    <Card key={l.id} className={`p-4 card-soft transition-all ${isHot ? 'ring-1 ring-orange-400' : ''} ${l.autoMatched && l.assignedProId === profile.id ? 'ring-2' : ''}`}
                      style={l.autoMatched && l.assignedProId === profile.id ? { boxShadow: '0 0 0 2px hsl(var(--primary))' } : {}}>
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Badge variant={revealed ? 'default' : 'outline'} className={revealed ? 'bg-emerald-600 text-white text-[10px]' : 'text-[10px] text-amber-700 border-amber-300'}>
                            {revealed ? 'Revealed' : 'Hidden'}
                          </Badge>
                          <Badge variant={l.status === 'new' ? 'default' : 'secondary'}>{l.status}</Badge>
                          {l.autoMatched && l.assignedProId === profile.id && (
                            <Badge className="bg-gradient-to-r from-purple-500 to-pink-500 text-white text-[10px]" data-testid="automatched-badge">
                              <Zap className="h-2.5 w-2.5 mr-0.5" />Auto-matched
                            </Badge>
                          )}
                          {isHot && <Badge className="bg-orange-500 text-white text-[10px]"><Flame className="h-2.5 w-2.5 mr-0.5" />Hot</Badge>}
                          {!isHot && isWarm && <Badge variant="outline" className="text-[10px] text-orange-600 border-orange-300">Warm</Badge>}
                          {Array.isArray(l.photos) && l.photos.length > 0 && (
                            <Badge variant="outline" className="text-[10px] gap-0.5 text-blue-600 border-blue-300">
                              <Camera className="h-2.5 w-2.5" />{l.photos.length} photo{l.photos.length > 1 ? 's' : ''}
                            </Badge>
                          )}
                        </div>
                        <span className="text-xs text-muted-foreground">{new Date(l.createdAt).toLocaleDateString()}</span>
                      </div>
                      <div className="font-semibold flex items-center gap-2">
                        <span>{l.service?.name || l.serviceSlug || 'Service'}</span>
                        {(() => {
                          // Compose client display name: revealed → full name; hidden → first name + last initial
                          const fullName = (l.name || '').trim();
                          const parts = fullName.split(/\s+/).filter(Boolean);
                          const displayName = revealed
                            ? (fullName || 'Client')
                            : parts.length >= 2 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : (parts[0] || 'Client');
                          return (
                            <span className="text-xs text-muted-foreground font-normal" data-testid={`lead-client-name-${l.id}`}>
                              · {displayName}
                            </span>
                          );
                        })()}
                      </div>
                      {(() => {
                        const city = ZIPS[l.zip]?.city || '';
                        const loc = [city, 'GA', l.zip].filter(Boolean).join(', ');
                        return (
                          <div className="text-xs text-muted-foreground" data-testid={`lead-location-${l.id}`}>
                            {loc} &middot; Budget {l.budget || '—'}
                          </div>
                        );
                      })()}
                      <div className="mt-1.5">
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
                      <p className="text-sm mt-2 line-clamp-2 text-muted-foreground">{l.details}</p>
                      {/* Photos strip */}
                      {Array.isArray(l.photos) && l.photos.length > 0 && (
                        <div className="flex gap-1.5 mt-2 flex-wrap" data-testid={`lead-photos-${l.id}`}>
                          {l.photos.map((src, i) => (
                            <button
                              key={`${src}-${i}`}
                              type="button"
                              onClick={() => revealed && setPhotoLightbox(src)}
                              className={`relative h-16 w-16 rounded-lg overflow-hidden border border-border shrink-0 ${revealed ? 'cursor-zoom-in hover:scale-105 transition-transform' : 'cursor-default'}`}
                              data-testid={`lead-photo-${l.id}-${i}`}
                            >
                              <img
                                src={src}
                                alt={`Photo ${i + 1}`}
                                className={`h-full w-full object-cover ${revealed ? '' : 'blur-md brightness-75'}`}
                                onError={e => { e.currentTarget.style.display = 'none'; }}
                              />
                              {!revealed && i === 0 && (
                                <span className="absolute inset-0 flex items-center justify-center">
                                  <Camera className="h-4 w-4 text-white drop-shadow" />
                                </span>
                              )}
                            </button>
                          ))}
                          {!revealed && (
                            <span className="text-[10px] text-muted-foreground self-center ml-1">
                              {l.photos.length} photo{l.photos.length > 1 ? 's' : ''} — reveal to view
                            </span>
                          )}
                        </div>
                      )}
                      {!revealed && (
                        <div className="mt-2">
                          <LeadMapSnippet lat={l.lat} lng={l.lng} size={120} label={`Approximate · ZIP ${l.zip}`} />
                        </div>
                      )}
                      <div className="mt-3 space-y-1">
                        {revealed ? (
                          <>
                            <div className="font-medium text-sm">{l.name}</div>
                            <div className="flex items-center gap-2 text-xs text-muted-foreground"><Phone className="h-3 w-3" />{l.phone}</div>
                            <div className="flex items-center gap-2 text-xs text-muted-foreground"><Mail className="h-3 w-3" />{l.email}</div>
                            {(l.address || l.zip) && (() => {
                              const city = ZIPS[l.zip]?.city || '';
                              const fullAddr = [l.address, city, 'GA', l.zip].filter(Boolean).join(', ');
                              const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fullAddr)}`;
                              return (
                                <div className="flex items-start gap-2 text-xs text-muted-foreground">
                                  <MapPin className="h-3 w-3 mt-0.5 shrink-0" />
                                  <span>{fullAddr}</span>
                                  <a href={mapsUrl} target="_blank" rel="noopener noreferrer"
                                    className="text-primary hover:underline shrink-0 flex items-center gap-0.5"
                                    data-testid={`maps-link-${l.id}`}>
                                    <ExternalLink className="h-2.5 w-2.5" />Map
                                  </a>
                                </div>
                              );
                            })()}
                          </>
                        ) : (
                          <div className="text-xs text-muted-foreground flex flex-col gap-1 bg-muted/40 rounded-lg p-2">
                            <div className="flex items-center gap-1">
                              <Lock className="h-3 w-3" />Contact hidden &middot; Costs {l.creditCost ?? l.service?.creditCost ?? 5} credits to reveal
                            </div>
                            {l.creditCost != null && l.basePrice != null && l.creditCost !== l.basePrice && (
                              <div
                                className={`flex items-center gap-1 text-[10px] ${l.creditCost > l.basePrice ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}
                                title={l.priceReason || ''}
                                data-testid="price-risk-hint"
                              >
                                {l.creditCost > l.basePrice ? '↑' : '↓'} {l.creditCost > l.basePrice ? 'above' : 'below'} base ({l.basePrice} cr) — {l.priceReason || 'risk-adjusted'}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="flex gap-2 mt-3">
                        <Button size="sm" variant="outline"
                          onClick={() => setPreviewLead(l)}
                          title="Preview lead"
                          data-testid={`lead-preview-btn-${l.id}`}>
                          <Eye className="h-4 w-4 mr-1" />Preview
                        </Button>
                        {!revealed ? (
                          <Button size="sm" onClick={() => reveal(l)} className="btn-primary flex-1">
                            <Eye className="h-4 w-4 mr-1" />Reveal ({profile.credits < (l.creditCost ?? l.service?.creditCost ?? 5) ? <span className="text-red-300">Need credits</span> : `${l.creditCost ?? l.service?.creditCost ?? 5} cr.`})
                          </Button>
                        ) : (
                          <>
                            <Button size="sm" onClick={() => setEstimateLead(l)} className="btn-primary flex-1">
                              <FileText className="h-4 w-4 mr-1" />Make estimate
                            </Button>
                            <Button size="sm" variant="outline"
                              onClick={async () => {
                                try {
                                  const token = localStorage.getItem('pl_token');
                                  const r = await fetch(`/api/leads/${l.id}/request-photos`, {
                                    method: 'POST',
                                    headers: { Authorization: `Bearer ${token}` },
                                  });
                                  toast.success(r.ok ? 'Photo request sent to client' : 'Failed to send');
                                } catch { toast.error('Failed to send'); }
                              }}
                              title="Ask client for more photos"
                              data-testid={`request-photos-btn-${l.id}`}
                            >
                              <ImagePlus className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}

            {/* Photo lightbox */}
            <Dialog open={!!photoLightbox} onOpenChange={() => setPhotoLightbox(null)}>
              <DialogContent className="max-w-2xl p-2 bg-black border-0" data-testid="photo-lightbox">
                {photoLightbox && <img src={photoLightbox} alt="Lead photo" className="w-full rounded-lg max-h-[80vh] object-contain" />}
              </DialogContent>
            </Dialog>

            {/* Lead preview dialog */}
            <Dialog open={!!previewLead} onOpenChange={(o) => { if (!o) setPreviewLead(null); }}>
              <DialogContent className="max-w-lg" data-testid="lead-preview-dialog">
                <DialogHeader>
                  <DialogTitle>
                    {previewLead?.service?.name || previewLead?.serviceSlug || 'Lead'}
                    {previewLead && (() => {
                      const isRev = (previewLead.revealedBy || []).includes(profile.id);
                      const fn = (previewLead.name || '').split(/\s+/).filter(Boolean);
                      const display = isRev
                        ? (previewLead.name || 'Client')
                        : fn.length >= 2 ? `${fn[0]} ${fn[fn.length - 1][0]}.` : (fn[0] || 'Client');
                      return <span className="ml-2 text-sm font-normal text-muted-foreground">— {display}</span>;
                    })()}
                  </DialogTitle>
                </DialogHeader>
                {previewLead && (() => {
                  const isRev = (previewLead.revealedBy || []).includes(profile.id);
                  const city = ZIPS[previewLead.zip]?.city || '';
                  const loc = [isRev && previewLead.address, city, 'GA', previewLead.zip].filter(Boolean).join(', ');
                  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loc)}`;
                  return (
                    <div className="space-y-3 text-sm">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={isRev ? 'default' : 'outline'} className={isRev ? 'bg-emerald-600 text-white text-[10px]' : 'text-[10px] text-amber-700 border-amber-300'}>
                          {isRev ? 'Revealed' : 'Hidden'}
                        </Badge>
                        <Badge variant="secondary">{previewLead.status}</Badge>
                      </div>
                      <div><span className="text-muted-foreground">Location:</span> {loc}</div>
                      <div><span className="text-muted-foreground">Budget:</span> {previewLead.budget || '—'}</div>
                      {previewLead.details && (
                        <div className="pt-2 border-t">
                          <div className="text-muted-foreground mb-1">Details</div>
                          <p className="whitespace-pre-wrap">{previewLead.details}</p>
                        </div>
                      )}
                      {isRev && (
                        <div className="pt-2 border-t space-y-1">
                          <div className="flex items-center gap-2"><Phone className="h-3 w-3" />{previewLead.phone}</div>
                          <div className="flex items-center gap-2"><Mail className="h-3 w-3" />{previewLead.email}</div>
                          <a href={mapsUrl} target="_blank" rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-primary hover:underline text-xs"
                            data-testid={`lead-preview-map-${previewLead.id}`}>
                            <ExternalLink className="h-3 w-3" />Open in Google Maps
                          </a>
                        </div>
                      )}
                      {Array.isArray(previewLead.photos) && previewLead.photos.length > 0 && (
                        <div className="grid grid-cols-3 gap-2 pt-2 border-t">
                          {previewLead.photos.map((src, i) => (
                            <img key={`${src}-${i}`} src={src} alt={`Photo ${i + 1}`}
                              onClick={() => isRev && setPhotoLightbox(src)}
                              className={`aspect-square object-cover rounded-lg ${isRev ? 'cursor-zoom-in' : 'blur-md brightness-75'}`}
                            />
                          ))}
                        </div>
                      )}
                      <div className="pt-3 border-t flex justify-end gap-2">
                        <Button size="sm" variant="outline" onClick={() => setPreviewLead(null)}>Close</Button>
                        <Button size="sm" className="btn-primary"
                          onClick={() => { router.push('/jobs/' + (previewLead.jobId || previewLead.id)); }}
                          data-testid={`lead-preview-open-${previewLead.id}`}>
                          <ExternalLink className="h-3 w-3 mr-1" />Open lead
                        </Button>
                      </div>
                    </div>
                  );
                })()}
              </DialogContent>
            </Dialog>
          </TabsContent>

          {/* QUOTES */}
          <TabsContent value="quotes" className="mt-4 space-y-3">
            <QuotesTab
              quotes={quotes}
              profile={profile}
              onConverted={() => { refresh(profile, user); }}
            />
          </TabsContent>

          {/* INVOICES */}
          <TabsContent value="invoices" className="mt-4 space-y-3">
            <InvoicesTab
              invoices={invoices}
              templates={templates}
              profile={profile}
              onBatchOpen={() => setBatchOpen(true)}
              onRefresh={() => refresh(profile, user)}
            />
          </TabsContent>

          {/* GUARANTEES */}
          <TabsContent value="guarantees" className="mt-4 space-y-3" data-testid="pro-guarantees">
            <ProGuaranteesTab
              leads={leads}
              profile={profile}
              onRefresh={() => refresh(profile, user)}
            />
          </TabsContent>

          {/* RECURRING */}
          <TabsContent value="recurring" className="mt-4 space-y-3">
            <div className="flex items-center justify-between mb-1">
              <div>
                <h3 className="font-semibold flex items-center gap-2"><Repeat className="h-4 w-4" /> Recurring invoices</h3>
                <p className="text-xs text-muted-foreground">Set it once — invoices auto-generate on the cadence you choose.</p>
              </div>
              <Button onClick={() => { setRecurringEditing(null); setRecurringOpen(true); }} className="btn-primary" data-testid="recurring-add-btn">
                <Plus className="h-4 w-4 mr-1" /> New recurring
              </Button>
            </div>
            {recurring.length === 0 ? (
              <Card className="p-12 text-center">
                <Repeat className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
                <p className="font-medium">No recurring schedules yet</p>
                <p className="text-sm text-muted-foreground mt-1">Great for retainers, monthly maintenance, lawn service, or cleaning routes.</p>
              </Card>
            ) : recurring.map((s) => (
              <Card key={s.id} className="p-4 card-soft" data-testid={`recurring-item-${s.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold flex items-center gap-2">
                      {s.clientName}
                      <Badge variant="outline" className="capitalize text-[10px]">{s.frequency}</Badge>
                      {!s.active && <Badge variant="secondary" className="text-[10px]">paused</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Next: {new Date(s.nextDueDate).toLocaleDateString()}
                      {s.lastGeneratedAt && ` · Last generated ${new Date(s.lastGeneratedAt).toLocaleDateString()}`}
                    </div>
                    <div className="text-xs text-muted-foreground">{(s.lineItems || []).length} line items · {s.notes ? s.notes.slice(0, 60) : 'No notes'}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={async () => {
                      const res = await fetch('/api/recurring-invoices/' + s.id + '/generate', { method: 'POST' });
                      if (res.ok) { toast.success('Invoice generated'); refresh(profile, user); }
                      else toast.error('Generate failed');
                    }} data-testid={`recurring-generate-${s.id}`}>
                      <Send className="h-4 w-4 mr-1" />Generate now
                    </Button>
                    <Button size="sm" variant="outline" onClick={async () => {
                      const res = await fetch('/api/recurring-invoices/' + s.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !s.active }) });
                      if (res.ok) { toast(s.active ? 'Paused' : 'Resumed'); refresh(profile, user); }
                    }}>
                      {s.active ? <><Pause className="h-4 w-4 mr-1" />Pause</> : <><Play className="h-4 w-4 mr-1" />Resume</>}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => { setRecurringEditing(s); setRecurringOpen(true); }}>
                      <Edit2 className="h-4 w-4" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={async () => {
                      if (!confirm('Delete this recurring schedule?')) return;
                      await fetch('/api/recurring-invoices/' + s.id, { method: 'DELETE' });
                      refresh(profile, user);
                      toast('Schedule deleted');
                    }}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </TabsContent>

          {/* TEMPLATES */}
          <TabsContent value="templates" className="mt-4 space-y-3">
            <div className="flex items-center justify-between mb-1">
              <div>
                <h3 className="font-semibold flex items-center gap-2"><Layers className="h-4 w-4" /> Estimate templates</h3>
                <p className="text-xs text-muted-foreground">Reusable line-item bundles — load into any estimate or batch invoice.</p>
              </div>
              <Button onClick={() => { setTplEditing(null); setTplOpen(true); }} className="btn-primary" data-testid="template-add-btn">
                <Plus className="h-4 w-4 mr-1" /> New template
              </Button>
            </div>
            {templates.length === 0 ? (
              <Card className="p-12 text-center">
                <Layers className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
                <p className="font-medium">No templates yet</p>
                <p className="text-sm text-muted-foreground mt-1">Build templates for common services (e.g. AC tune-up, drain cleaning, lawn package) to send estimates 10× faster.</p>
              </Card>
            ) : (
              <div className="grid md:grid-cols-2 gap-3">
                {templates.map((t) => (
                  <Card key={t.id} className="p-4 card-soft" data-testid={`template-item-${t.id}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{t.name}</div>
                        {t.description && <div className="text-xs text-muted-foreground line-clamp-2">{t.description}</div>}
                        <div className="text-xs text-muted-foreground mt-1">{(t.lineItems || []).length} line items · markup {t.markup}% · tax {t.tax}%</div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => { setTplEditing(t); setTplOpen(true); }}>
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={async () => {
                          if (!confirm('Delete this template?')) return;
                          await fetch('/api/estimate-templates/' + t.id, { method: 'DELETE' });
                          refresh(profile, user);
                          toast('Template deleted');
                        }}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>

          {/* CHAT */}
          <TabsContent value="chat" className="mt-4">
            <Card className="p-4 card-soft">
              <h3 className="font-semibold mb-3">Messages</h3>
              {chatRooms.length === 0 && (
                <div className="py-8 text-center">
                  <MessageSquare className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
                  <p className="text-sm text-muted-foreground">No conversations yet. Clients will message you when they see your profile.</p>
                </div>
              )}
              <div className="space-y-2">
                {chatRooms.map(room => (
                  <button key={room.id} onClick={() => router.push('/chat?room=' + room.id)} className="w-full text-left p-3 rounded-xl border hover:bg-muted/50 transition-colors">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="h-9 w-9 rounded-full flex items-center justify-center text-sm font-bold shrink-0 bg-secondary text-secondary-foreground">
                          {(room.otherUser?.name || '?')[0].toUpperCase()}
                        </div>
                        <div>
                          <div className="font-medium text-sm">{room.otherProfile?.businessName || room.otherUser?.name || 'Unknown'}</div>
                          <div className="text-xs text-muted-foreground line-clamp-1">{room.lastMessage || 'No messages yet'}</div>
                        </div>
                      </div>
                      {room.unreadCount > 0 && (
                        <Badge className="shrink-0 bg-primary">{room.unreadCount}</Badge>
                      )}
                    </div>
                  </button>
                ))}
              </div>
              <Button className="mt-4 w-full" variant="outline" onClick={() => router.push('/chat')}>
                <MessageSquare className="h-4 w-4 mr-2" />Open full messages
              </Button>
            </Card>
          </TabsContent>

          {/* MAP */}
          <TabsContent value="map" className="mt-4">
            <ProMapTab profile={profile} />
          </TabsContent>

          {/* SCHEDULE */}
          <TabsContent value="schedule" className="mt-4">
            <div className="h-[700px] flex flex-col">
              <ScheduleCalendar proId={profile.id} userId={user.id} />
            </div>
          </TabsContent>

          {/* REVIEWS */}
          <TabsContent value="reviews" className="mt-4">
            <Card className="p-5 card-soft mb-4">
              <div className="flex items-center gap-6">
                <div className="text-center">
                  <div className="text-5xl font-black">{profile.rating?.toFixed?.(1) || '—'}</div>
                  <div className="flex gap-0.5 justify-center mt-1">
                    {[1,2,3,4,5].map(i => (
                      <Star key={i} className={`h-4 w-4 ${i <= Math.round(profile.rating || 0) ? 'fill-yellow-400 text-yellow-400' : 'text-muted-foreground'}`} />
                    ))}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">{profile.reviewsCount} reviews</div>
                </div>
                <div className="flex-1">
                  {[5,4,3,2,1].map(star => {
                    const count = reviewBuckets[star] || 0;
                    const pct = reviews.length ? (count / reviews.length) * 100 : 0;
                    return (
                      <div key={star} className="flex items-center gap-2 text-xs mb-1">
                        <span className="w-6">{star}★</span>
                        <Progress value={pct} className="flex-1 h-2" />
                        <span className="text-muted-foreground w-4 text-right">{count}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </Card>
            <div className="space-y-3">
              {reviews.length === 0 && (
                <Card className="p-12 text-center">
                  <Star className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
                  <p className="font-medium">No reviews yet</p>
                  <p className="text-sm text-muted-foreground mt-1">Complete jobs to earn your first review.</p>
                </Card>
              )}
              {reviews.map(r => (
                <Card key={r.id} className="p-4 card-soft">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="font-semibold">{r.author}</div>
                      <div className="flex gap-0.5 mt-0.5">{[1,2,3,4,5].map(i => <Star key={i} className={`h-3.5 w-3.5 ${i <= r.rating ? 'fill-yellow-400 text-yellow-400' : 'text-muted-foreground'}`} />)}</div>
                    </div>
                    <span className="text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleDateString()}</span>
                  </div>
                  <p className="text-sm mt-2">{r.comment}</p>
                </Card>
              ))}
            </div>
          </TabsContent>

          {/* ANALYTICS — heavy charts loaded lazily via next/dynamic */}
          <TabsContent value="analytics" className="mt-4" data-testid="pro-analytics">
            <ProAnalyticsRich
              analytics={analytics}
              analyticsDays={analyticsDays}
              onChangeDays={setAnalyticsDays}
            />
          </TabsContent>

          {/* PROFILE EDIT */}
          <TabsContent value="profile" className="mt-4">
            <Card className="p-5 card-soft">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold">Public profile</h3>
                <div className="flex gap-2">
                  {profileEdit ? (
                    <>
                      <Button size="sm" onClick={saveProfile} className="btn-primary"><Save className="h-4 w-4 mr-1" />Save</Button>
                      <Button size="sm" variant="outline" onClick={() => setProfileEdit(false)}>Cancel</Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => {
                      // Re-sync form from latest profile snapshot so newly-loaded category/skills appear
                      setProfileForm({
                        bio: profile.bio || '',
                        hourlyRate: profile.hourlyRate || 75,
                        avatarUrl: profile.avatarUrl || '',
                        categoryId: profile.categoryId || null,
                        skillIds: Array.isArray(profile.skillIds) ? profile.skillIds : [],
                        firstName: profile.firstName || '',
                        lastName: profile.lastName || '',
                        businessName: profile.businessName || '',
                        email: profile.email || '',
                        phone: profile.phone || '',
                        street: profile.street || '',
                        city: profile.city || '',
                        state: profile.state || '',
                        zipcode: profile.zipcode || profile.zip || '',
                      });
                      setProfileEdit(true);
                    }}><Edit2 className="h-4 w-4 mr-1" />Edit</Button>
                  )}
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-5">
                <div className="space-y-3">
                  {/* Contact + Address fields */}
                  <div className="grid grid-cols-2 gap-2" data-testid="profile-contact-fields">
                    <div>
                      <Label>First name</Label>
                      <Input value={profileEdit ? profileForm.firstName : profile.firstName || ''} readOnly={!profileEdit}
                        onChange={e => setProfileForm({ ...profileForm, firstName: e.target.value })}
                        className={!profileEdit ? 'bg-muted/30' : ''}
                        data-testid="profile-firstName" />
                    </div>
                    <div>
                      <Label>Last name</Label>
                      <Input value={profileEdit ? profileForm.lastName : profile.lastName || ''} readOnly={!profileEdit}
                        onChange={e => setProfileForm({ ...profileForm, lastName: e.target.value })}
                        className={!profileEdit ? 'bg-muted/30' : ''}
                        data-testid="profile-lastName" />
                    </div>
                  </div>
                  <div>
                    <Label>Business name</Label>
                    <Input value={profileEdit ? profileForm.businessName : profile.businessName || ''} readOnly={!profileEdit}
                      onChange={e => setProfileForm({ ...profileForm, businessName: e.target.value })}
                      className={!profileEdit ? 'bg-muted/30' : ''}
                      data-testid="profile-businessName" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label>Email</Label>
                      <Input type="email" value={profileEdit ? profileForm.email : profile.email || ''} readOnly={!profileEdit}
                        onChange={e => setProfileForm({ ...profileForm, email: e.target.value })}
                        className={!profileEdit ? 'bg-muted/30' : ''}
                        data-testid="profile-email" />
                    </div>
                    <div>
                      <Label>Phone</Label>
                      <Input type="tel" value={profileEdit ? profileForm.phone : profile.phone || ''} readOnly={!profileEdit}
                        onChange={e => setProfileForm({ ...profileForm, phone: e.target.value })}
                        className={!profileEdit ? 'bg-muted/30' : ''}
                        data-testid="profile-phone" />
                    </div>
                  </div>
                  <div>
                    <Label>Street</Label>
                    {profileEdit ? (
                      <AddressAutocomplete
                        value={profileForm.street}
                        onChange={(text) => setProfileForm({ ...profileForm, street: text })}
                        onPick={(parts) => setProfileForm(f => ({
                          ...f,
                          street: parts.street || f.street,
                          city:   parts.city   || f.city,
                          state:  parts.state  || f.state,
                          zipcode: parts.zipcode || f.zipcode,
                        }))}
                        placeholder="123 Main St"
                        testid="profile-street"
                      />
                    ) : (
                      <Input value={profile.street || ''} readOnly className="bg-muted/30" data-testid="profile-street-input" />
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-1">
                      <Label>City</Label>
                      <Input value={profileEdit ? profileForm.city : profile.city || ''} readOnly={!profileEdit}
                        onChange={e => setProfileForm({ ...profileForm, city: e.target.value })}
                        className={!profileEdit ? 'bg-muted/30' : ''}
                        data-testid="profile-city" />
                    </div>
                    <div className="col-span-1">
                      <Label>State</Label>
                      <Input value={profileEdit ? profileForm.state : profile.state || ''} readOnly={!profileEdit}
                        onChange={e => setProfileForm({ ...profileForm, state: e.target.value })}
                        maxLength={2}
                        placeholder="GA"
                        className={!profileEdit ? 'bg-muted/30' : ''}
                        data-testid="profile-state" />
                    </div>
                    <div className="col-span-1">
                      <Label>ZIP</Label>
                      <Input value={profileEdit ? profileForm.zipcode : profile.zipcode || profile.zip || ''} readOnly={!profileEdit}
                        onChange={e => setProfileForm({ ...profileForm, zipcode: e.target.value })}
                        className={!profileEdit ? 'bg-muted/30' : ''}
                        data-testid="profile-zip" />
                    </div>
                  </div>
                  <div>
                    <Label>Bio</Label>
                    <Textarea rows={4} value={profileEdit ? profileForm.bio : profile.bio || ''} readOnly={!profileEdit} onChange={e => setProfileForm({ ...profileForm, bio: e.target.value })} className={!profileEdit ? 'bg-muted/30' : ''} />
                  </div>
                  <div>
                    <Label>Hourly rate ($)</Label>
                    <Input type="number" value={profileEdit ? profileForm.hourlyRate : profile.hourlyRate || 75} readOnly={!profileEdit} onChange={e => setProfileForm({ ...profileForm, hourlyRate: parseFloat(e.target.value) || 0 })} className={!profileEdit ? 'bg-muted/30' : ''} />
                  </div>
                  <div>
                    <Label>Avatar URL</Label>
                    <Input value={profileEdit ? profileForm.avatarUrl : profile.avatarUrl || ''} readOnly={!profileEdit} onChange={e => setProfileForm({ ...profileForm, avatarUrl: e.target.value })} placeholder="https://..." className={!profileEdit ? 'bg-muted/30' : ''} />
                  </div>

                  {/* Category + Skills */}
                  <div className="pt-2" data-testid="profile-category-skills-section">
                    {profileEdit ? (
                      <CategorySkillsEditor
                        value={{ categoryId: profileForm.categoryId, skillIds: profileForm.skillIds }}
                        onChange={(next) => setProfileForm(f => ({ ...f, ...next }))}
                      />
                    ) : (
                      <CategorySkillsEditor
                        value={{ categoryId: profile.categoryId, skillIds: profile.skillIds || [] }}
                        readOnly
                      />
                    )}
                  </div>
                  <div className="p-3 bg-muted/40 rounded-xl text-sm space-y-2">
                    <div className="font-semibold">Home Pro Score™ breakdown</div>
                    {[
                      { label: 'Rating (40 pts)', value: Math.round(((profile.rating || 0) / 5) * 40) },
                      { label: 'Verification (20 pts)', value: (profile.verifiedPhone ? 15 : 0) + (profile.verifiedEmail ? 5 : 0) },
                      { label: 'Completeness (20 pts)', value: Math.round(((profile.completeness || 0) / 100) * 20) },
                      { label: 'Response speed (20 pts)', value: (profile.responseHours || 24) <= 2 ? 20 : (profile.responseHours || 24) <= 4 ? 15 : 10 }
                    ].map(s => (
                      <div key={s.label} className="flex justify-between">
                        <span className="text-muted-foreground">{s.label}</span>
                        <span className="font-bold">{s.value}</span>
                      </div>
                    ))}
                    <div className="flex justify-between font-bold border-t pt-1">
                      <span>Total</span><span className="text-primary">{profile.homeProScore || 0} / 100</span>
                    </div>
                  </div>
                </div>
                <div className="space-y-3">
                  <Label>Portfolio ({(profile.portfolio || []).length} images)</Label>
                  <div className="grid grid-cols-3 gap-2">
                    {(profile.portfolio || []).map((u) => (
                      <img key={u} src={u} alt="portfolio" className="aspect-square object-cover rounded-lg" />
                    ))}
                    {(profile.portfolio || []).length === 0 && (
                      <div className="col-span-3 py-8 text-center text-sm text-muted-foreground border-2 border-dashed rounded-xl">
                        No portfolio images yet
                      </div>
                    )}
                  </div>
                  <Button variant="outline" size="sm" onClick={() => router.push('/pro/' + profile.id)} className="w-full">
                    View public profile
                  </Button>
                </div>
              </div>
            </Card>

            {/* Auto-match settings */}
            <div className="mt-4">
              <AutoMatchSettings
                profile={profile}
                services={services}
                analytics={analytics}
                onSaved={() => refresh(profile, user)}
              />
            </div>

            {/* Refer a pro, earn credits */}
            <ReferralCard proId={profile.id} />

            {/* Google Reviews import + Share */}
            <Card className="p-5 card-soft mt-4" data-testid="google-reviews-card">
              <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
                <div>
                  <h3 className="font-semibold flex items-center gap-2">
                    <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300 font-bold text-xs">G</span>
                    Google reviews
                  </h3>
                  <p className="text-xs text-muted-foreground">Import existing Google Business reviews to bootstrap your profile credibility.</p>
                </div>
                <ShareButton url={`/pro/${profile.id}`} title={profile.businessName} text={`Check out ${profile.businessName} on Punchlistings`} />
              </div>
              <GoogleReviewsImporter proId={profile.id} onImported={() => refresh(profile, user)} />
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      <EstimateDialog lead={estimateLead} onClose={() => setEstimateLead(null)} profile={profile} templates={templates} onCreated={() => { refresh(profile, user); setTab('quotes'); }} onTemplateSaved={() => refresh(profile, user)} />
      <TemplateDialog open={tplOpen} onClose={() => setTplOpen(false)} editing={tplEditing} profile={profile} onSaved={() => refresh(profile, user)} />
      <RecurringDialog open={recurringOpen} onClose={() => setRecurringOpen(false)} editing={recurringEditing} profile={profile} templates={templates} onSaved={() => refresh(profile, user)} />
      <BatchInvoiceDialog open={batchOpen} onClose={() => setBatchOpen(false)} profile={profile} templates={templates} onCreated={() => { refresh(profile, user); setTab('invoices'); }} />
    </div>
  );
}

