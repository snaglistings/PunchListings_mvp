'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Heart, Star, Calendar, MessageSquare, FileText, MapPin, Clock, Shield, ArrowRight, BookOpen, Users, Home, Plus, Pencil, Trash2, Image as ImageIcon, Filter, Inbox, Lock as LockIcon } from 'lucide-react';
import { toast } from 'sonner';
import ServiceRequestModal from '@/components/ServiceRequestModal';
import ClientDocuments from '@/components/ClientDocuments';
import AccountVerification from '@/components/AccountVerification';
import GoogleAccountLink from '@/components/GoogleAccountLink';
import ClientProfile from '@/components/ClientProfile';
import ClientMapTab from '@/components/ClientMapTab';
import ScheduleCalendar from '@/components/ScheduleCalendar';
import LeadDetailModal from '@/components/LeadDetailModal';

export default function ClientDashboard() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [sessionError,setSessionError]=useState('');
  const [profile, setProfile] = useState(null);
  const [favorites, setFavorites] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [leads, setLeads] = useState([]);
  const [moodboard, setMoodboard] = useState([]);
  const [tab, setTab] = useState('overview');
  const [services, setServices] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [disputeModal, setDisputeModal] = useState(false);
  const [disputeForm, setDisputeForm] = useState({ subject: '', description: '', leadId: '', proId: '' });
  const [disputeProNames, setDisputeProNames] = useState({});
  const [moodModalOpen, setMoodModalOpen] = useState(false);
  const [moodEditing, setMoodEditing] = useState(null); // null = creating, otherwise item being edited
  const [moodForm, setMoodForm] = useState({ url: '', title: '', note: '', industry: 'general' });
  const [moodFilter, setMoodFilter] = useState('all');
  const [selectedLead, setSelectedLead] = useState(null);

  const MOOD_INDUSTRIES = ['general', 'kitchen', 'bathroom', 'lawn', 'painting', 'flooring', 'roofing', 'exterior', 'interior'];

  useEffect(() => {
    const controller=new AbortController();
    let active=true;
    (async()=>{
      try{
        const r=await fetch('/api/auth/me',{cache:'no-store',signal:controller.signal});
        if(!active)return;
        if(r.status===401||r.status===403){setSessionError('Sign in to access your homeowner dashboard.');return;}
        if(!r.ok)throw Error('Could not load your account.');
        const {user:u,profile:p}=await r.json();
        if(!active)return;
        if(u?.role!=='client'){setSessionError('A homeowner account is required.');return;}
        setUser(u);setProfile(p);
        try{localStorage.setItem('pl_user',JSON.stringify(u));localStorage.setItem('pl_profile',JSON.stringify(p));}catch{}
        loadAll(u).catch(()=>{if(active)toast.error('Could not load dashboard data.');});
      }catch(e){if(active&&e.name!=='AbortError')setSessionError('Could not load your account. Please retry.');}
    })();
    fetch('/api/services').then(r => {if(!r.ok)throw Error('Services unavailable');return r.json();}).then(setServices).catch(() => toast.error('Could not load services.'));
    // Read tab from URL (avoids useSearchParams suspense issue in prod build)
    if (typeof window !== 'undefined') {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (t) setTab(t);
    }
    return ()=>{active=false;controller.abort();};
  }, []);

  const loadAll = async (u) => {
    const [favs, appts, mood, allLeads] = await Promise.all([
      fetch('/api/favorites?userId=' + u.id).then(r => r.json()),
      fetch('/api/schedule/appointments?clientId=' + u.id).then(r => r.json()),
      fetch('/api/moodboard?userId=' + u.id).then(r => r.json()),
      fetch('/api/leads').then(r => r.json()),
    ]);
    setFavorites(Array.isArray(favs) ? favs : []);
    setAppointments(Array.isArray(appts) ? appts : []);
    setMoodboard(Array.isArray(mood) ? mood : []);
    // Filter leads to those belonging to this client. Newer leads carry
    // `clientId` (set when the client is logged in); older / anonymous leads
    // are matched by lowercase email fallback. Either match qualifies.
    const myEmail = (u.email || '').toLowerCase();
    setLeads(Array.isArray(allLeads)
      ? allLeads.filter((l) => l.clientId === u.id || (l.email || '').toLowerCase() === myEmail)
      : []
    );
  };

  const removeFavorite = async (proId) => {
    const response = await fetch('/api/favorites/' + proId + '?userId=' + user.id, { method: 'DELETE' });
    if (!response.ok) { toast.error('Could not remove favorite. Reload and retry.'); return; }
    setFavorites(favorites.filter(f => f.id !== proId));
    toast('Removed from favorites');
  };

  const submitDispute = async () => {
    const selectedCase = disputeCases.find(item => item.lead.id === disputeForm.leadId);
    if (!selectedCase || !selectedCase.proIds.includes(disputeForm.proId)) {
      toast.error('Choose a request and matched professional');
      return;
    }
    if (!disputeForm.subject.trim() || !disputeForm.description.trim()) {
      toast.error('Please fill in all fields');
      return;
    }
    try {
      const res = await fetch('/api/disputes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: user.id,
          leadId: disputeForm.leadId,
          proId: disputeForm.proId,
          subject: disputeForm.subject,
          description: disputeForm.description,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to submit help request');
      toast.success('Help request filed. Our team will review it.');
      setDisputeModal(false);
      setDisputeForm({ subject: '', description: '', leadId: '', proId: '' });
    } catch (error) {
      toast.error(error.message || 'Failed to submit');
    }
  };

  const openMoodCreate = () => {
    setMoodEditing(null);
    setMoodForm({ url: '', title: '', note: '', industry: 'general' });
    setMoodModalOpen(true);
  };

  const openMoodEdit = (item) => {
    setMoodEditing(item);
    setMoodForm({ url: item.url || '', title: item.title || '', note: item.note || '', industry: item.industry || 'general' });
    setMoodModalOpen(true);
  };

  const saveMood = async () => {
    const url = (moodForm.url || '').trim();
    if (!url) { toast.error('Image URL is required'); return; }
    if (!/^https?:\/\//i.test(url)) { toast.error('Use a valid http(s) image URL'); return; }
    if (moodEditing) {
      const res = await fetch('/api/moodboard/' + moodEditing.id + '?userId=' + user.id, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(moodForm)
      });
      if (!res.ok) { toast.error('Update failed'); return; }
      const updated = await res.json();
      setMoodboard(moodboard.map((m) => (m.id === updated.id ? updated : m)));
      toast.success('Inspiration updated');
    } else {
      const res = await fetch('/api/moodboard', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: user.id, ...moodForm })
      });
      if (!res.ok) { toast.error('Failed to add'); return; }
      const created = await res.json();
      setMoodboard([created, ...moodboard]);
      toast.success('Added to your moodboard');
    }
    setMoodModalOpen(false);
  };

  const deleteMood = async (item) => {
    const res = await fetch('/api/moodboard/' + item.id + '?userId=' + user.id, { method: 'DELETE' });
    if (!res.ok) { toast.error('Delete failed'); return; }
    setMoodboard(moodboard.filter((m) => m.id !== item.id));
    toast('Removed from moodboard');
  };

  const disputeCases = leads.flatMap(lead => {
    const proIds = [...new Set([
      lead.assignedProId,
      ...(Array.isArray(lead.revealedBy) ? lead.revealedBy : []),
    ].filter(id => typeof id === 'string' && id.length > 0))];
    return proIds.length ? [{ lead, proIds }] : [];
  });
  const selectedDisputeCase = disputeCases.find(item => item.lead.id === disputeForm.leadId);
  const openDisputeModal = () => {
    const firstCase = disputeCases[0];
    setDisputeForm(form => ({
      ...form,
      leadId: firstCase?.lead.id || '',
      proId: firstCase?.proIds[0] || '',
    }));
    setDisputeModal(true);
  };

  useEffect(() => {
    if (!disputeModal) return;
    let active = true;
    const ids = [...new Set(disputeCases.flatMap(item => item.proIds))];
    Promise.all(ids.map(async id => {
      try {
        const response = await fetch(`/api/pros/${encodeURIComponent(id)}`);
        if (!response.ok) return [id, null];
        const profile = await response.json();
        return [id, profile.businessName || profile.ownerName || null];
      } catch {
        return [id, null];
      }
    })).then(entries => {
      if (active) setDisputeProNames(Object.fromEntries(entries.filter(([, name]) => name)));
    });
    return () => { active = false; };
  }, [disputeModal, leads]);

  const filteredMood = moodFilter === 'all' ? moodboard : moodboard.filter((m) => (m.industry || 'general') === moodFilter);

  if (!user) return <div><Header variant="client"/><main className="p-10 text-center space-y-3"><p role="status">{sessionError||'Loading your account…'}</p>{sessionError&&<div className="flex justify-center gap-2"><Button onClick={()=>router.push('/login')}>Sign in</Button><Button variant="outline" onClick={()=>window.location.reload()}>Retry</Button></div>}</main></div>;

  return (
    <div className="min-h-screen">
      <Header variant="client" />
      <div className="container mx-auto px-4 py-6 max-w-6xl">
        {/* Welcome strip */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">Welcome back, {user.name?.split(' ')[0]}</h1>
            <p className="text-sm text-muted-foreground">Manage your projects, pros, and appointments</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={()=>router.push('/client/profile')} data-testid="edit-client-profile"><Pencil className="h-4 w-4 mr-2"/>My Profile</Button>
            <Button onClick={() => setModalOpen(true)} className="btn-primary">+ New request</Button>
            <Button variant="outline" onClick={openDisputeModal}>Help!</Button>
          </div>
        </div>

        {tab!=='profile'&&<><AccountVerification /><GoogleAccountLink /></>}
        {/* Quick stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
          {[
            { label: 'Saved pros', value: favorites.length, icon: Heart, tab: 'favorites' },
            { label: 'Appointments', value: appointments.length, icon: Calendar, tab: 'appointments' },
            { label: 'Messages', value: '→', icon: MessageSquare, tab: null, action: () => router.push('/chat') },
            { label: 'Forum', value: '→', icon: BookOpen, tab: null, action: () => router.push('/forum') }
          ].map(c => (
            <Card key={c.label} className="p-4 card-soft cursor-pointer hover:shadow-md transition-shadow" onClick={c.action || (() => c.tab && setTab(c.tab))}>
              <c.icon className="h-4 w-4 mb-2 text-primary" />
              <div className="text-2xl font-bold">{c.value}</div>
              <div className="text-xs text-muted-foreground">{c.label}</div>
            </Card>
          ))}
        </div>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="flex w-full justify-start overflow-x-auto whitespace-nowrap">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="profile" data-testid="tab-profile">My Profile</TabsTrigger>
            <TabsTrigger value="map" data-testid="tab-map">Map</TabsTrigger>
            <TabsTrigger value="favorites" data-testid="tab-favorites">My Team</TabsTrigger>
            <TabsTrigger value="appointments">Appointments</TabsTrigger>
            <TabsTrigger value="requests" data-testid="tab-requests">Requests</TabsTrigger>
            <TabsTrigger value="estimates" data-testid="tab-estimates">Estimates</TabsTrigger>
            <TabsTrigger value="invoices" data-testid="tab-invoices">Invoices</TabsTrigger>
            <TabsTrigger value="moodboard" data-testid="tab-moodboard">Inspiration</TabsTrigger>
          </TabsList>

          <TabsContent value="profile" className="mt-4"><ClientProfile onSaved={data=>{setUser(old=>({...old,...data.user}));setProfile(old=>({...old,...data.profile}));try{const u=JSON.parse(localStorage.getItem('pl_user')||'{}');const p=JSON.parse(localStorage.getItem('pl_profile')||'{}');localStorage.setItem('pl_user',JSON.stringify({...u,...data.user}));localStorage.setItem('pl_profile',JSON.stringify({...p,...data.profile}));}catch{}}}/></TabsContent>
          <TabsContent value="estimates" className="mt-4"><ClientDocuments kind="quotes" /></TabsContent>
          <TabsContent value="invoices" className="mt-4"><ClientDocuments kind="invoices" /></TabsContent>
          {/* MAP */}
          <TabsContent value="map" className="mt-4">
            <ClientMapTab user={user} onNewRequest={() => setModalOpen(true)} />
          </TabsContent>

          {/* OVERVIEW */}
          <TabsContent value="overview" className="mt-4 space-y-4">
            <div className="grid md:grid-cols-2 gap-4">
              <Card className="p-4 card-soft">
                <h3 className="font-semibold mb-3">Saved pros ({favorites.length})</h3>
                {favorites.length === 0 ? (
                  <div className="text-sm text-muted-foreground">
                    <p>No saved pros yet.</p>
                    <Button variant="link" className="p-0 h-auto" onClick={() => router.push('/')}>Browse pros →</Button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {favorites.slice(0, 3).map(pro => (
                      <div key={pro.id} className="flex items-center gap-2">
                        <img src={pro.avatarUrl} alt="" className="h-8 w-8 rounded-lg object-cover" />
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium truncate">{pro.businessName}</div>
                          <div className="text-xs text-muted-foreground flex items-center gap-1"><Star className="h-3 w-3 fill-yellow-400 text-yellow-400" />{pro.rating?.toFixed?.(1)}</div>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => router.push('/pro/' + pro.id)}>View</Button>
                      </div>
                    ))}
                    {favorites.length > 3 && <Button variant="link" className="p-0 h-auto text-sm" onClick={() => setTab('favorites')}>See all {favorites.length} →</Button>}
                  </div>
                )}
              </Card>
              <Card className="p-4 card-soft">
                <h3 className="font-semibold mb-3">Upcoming appointments ({appointments.filter(a => a.status !== 'cancelled').length})</h3>
                {appointments.length === 0 ? (
                  <div className="text-sm text-muted-foreground">
                    <p>No appointments yet.</p>
                    <Button variant="link" className="p-0 h-auto" onClick={() => router.push('/')}>Find a pro →</Button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {appointments.slice(0, 3).map(appt => (
                      <div key={appt.id} className="text-sm p-2 border rounded-lg">
                        <div className="font-medium">{appt.service}</div>
                        <div className="text-xs text-muted-foreground">{appt.date} &middot; {appt.startTime}</div>
                        <Badge variant={appt.status === 'confirmed' ? 'default' : 'secondary'} className="mt-1">{appt.status}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
            <Card className="p-4 card-soft">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold">Quick actions</h3>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {[
                  { label: 'Find a Pro', icon: Home, action: () => router.push('/') },
                  { label: 'Messages', icon: MessageSquare, action: () => router.push('/chat') },
                  { label: 'Community Forum', icon: BookOpen, action: () => router.push('/forum') },
                  { label: 'Request a quote', icon: FileText, action: () => setModalOpen(true) }
                ].map(a => (
                  <button key={a.label} onClick={a.action} className="card-soft p-3 text-center hover:scale-[1.02] transition-transform">
                    <a.icon className="h-5 w-5 mx-auto mb-1 text-primary" />
                    <div className="text-xs font-medium">{a.label}</div>
                  </button>
                ))}
              </div>
            </Card>
          </TabsContent>

          {/* FAVORITES / MY TEAM */}
          <TabsContent value="favorites" className="mt-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="font-semibold flex items-center gap-2"><Users className="h-4 w-4" /> My Team ({favorites.length})</h3>
                <p className="text-xs text-muted-foreground">Your trusted lineup of saved pros — the team you call first.</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => router.push('/')}>+ Add to team</Button>
            </div>
            {favorites.length === 0 && (
              <Card className="p-8 text-center">
                <Heart className="h-8 w-8 mx-auto mb-2 opacity-30" />
                <p className="text-sm text-muted-foreground mb-3">You haven't saved any pros yet.</p>
                <Button onClick={() => router.push('/')} className="btn-primary">Browse pros</Button>
              </Card>
            )}
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
              {favorites.map(pro => (
                <Card key={pro.id} className="p-4 card-soft">
                  <div className="flex gap-3">
                    <img src={pro.avatarUrl} alt="" className="h-14 w-14 rounded-xl object-cover" />
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold truncate">{pro.businessName}</div>
                      <div className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Star className="h-3 w-3 fill-yellow-400 text-yellow-400" />{pro.rating?.toFixed?.(1)} &middot; {pro.reviewsCount} reviews
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {(pro.badges || []).slice(0, 1).map(b => <Badge key={b} variant="secondary" className="text-[10px]">{b}</Badge>)}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2 mt-3">
                    <Button size="sm" className="flex-1 btn-primary" onClick={() => router.push('/pro/' + pro.id)}>View profile</Button>
                    <Button size="sm" variant="outline" onClick={() => removeFavorite(pro.id)}><Heart className="h-4 w-4 fill-red-400 text-red-400" /></Button>
                  </div>
                </Card>
              ))}
            </div>
          </TabsContent>

          {/* APPOINTMENTS */}
          <TabsContent value="appointments" className="mt-4">
            <ScheduleCalendar userId={user?.id} userRole="client" readOnly={false} />
          </TabsContent>

          {/* REQUESTS (leads filed by this client) */}
          <TabsContent value="requests" className="mt-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="font-semibold flex items-center gap-2"><Inbox className="h-4 w-4" /> Your service requests</h3>
                <p className="text-xs text-muted-foreground">
                  {leads.length} request{leads.length === 1 ? '' : 's'} · closes automatically once 5 pros unlock your contact info
                </p>
              </div>
              <Button size="sm" onClick={() => setModalOpen(true)} data-testid="new-request-btn">
                <Plus className="h-4 w-4 mr-1.5" />New request
              </Button>
            </div>

            {leads.length === 0 && (
              <Card className="p-6 text-center text-sm text-muted-foreground" data-testid="requests-empty">
                You haven't filed any requests yet. Tap <strong>New request</strong> to get matched with pros.
              </Card>
            )}

            <div className="space-y-2">
              {leads.map((l) => {
                const isClosed = l.status === 'closed' || l.slotsLeft === 0;
                const isCancelled = l.status === 'cancelled';
                return (
                  <Card
                    key={l.id}
                    className={`p-3 cursor-pointer hover:shadow-md transition-shadow ${isCancelled ? 'opacity-60' : ''} ${isClosed ? 'border-amber-300/60 bg-amber-50/30 dark:bg-amber-950/20' : ''}`}
                    onClick={() => setSelectedLead(l)}
                    data-testid={`request-card-${l.id}`}
                  >
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold capitalize">{l.serviceSlug?.replace(/-/g, ' ') || 'Service'}</span>
                          <Badge
                            variant={isCancelled ? 'destructive' : isClosed ? 'outline' : (l.unlockCount > 0 ? 'default' : 'secondary')}
                            className="capitalize text-[10px]"
                            data-testid={`request-status-${l.id}`}
                          >
                            {l.status==='draft'?'awaiting your confirmation':isCancelled ? 'cancelled' : isClosed ? 'closed' : (l.unlockCount > 0 ? 'accepted' : 'pending')}
                          </Badge>
                          {l.budget && <Badge variant="outline" className="text-[10px]">{l.budget}</Badge>}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{l.details}</p>
                        {l.status==='draft'&&<div className="mt-2 space-y-2" onClick={e=>e.stopPropagation()}><p className="text-sm">Review the request and its contact information before publishing. Professionals may purchase access to your contact details after you confirm.</p><dl className="text-xs space-y-1"><div><dt className="font-semibold">Project</dt><dd>{l.details}</dd></div><div><dt className="font-semibold">Contact</dt><dd>{l.name} · {l.email} · {l.phone}</dd></div><div><dt className="font-semibold">Location</dt><dd>{l.address} {l.zip}</dd></div><div><dt className="font-semibold">Budget</dt><dd>{l.budget||"Not specified"}</dd></div></dl><Button size="sm" data-testid={'publish-draft-'+l.id} onClick={async()=>{if(!window.confirm('I confirm these project and contact details and consent to publish this service request.'))return;try{const r=await fetch('/api/leads/'+encodeURIComponent(l.id)+'/publish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({consent:true,expectedUpdatedAt:l.updatedAt??null})});const d=await r.json();if(!r.ok)throw Error(d.error||'Publication failed');setLeads(prev=>prev.map(x=>x.id===l.id?{...x,status:'active',consent:true}:x));toast.success('Request published');}catch(e){toast.error(e.message);}}}>Confirm and publish</Button></div>}
                        <div className="flex items-center gap-3 text-[11px] text-muted-foreground mt-1.5">
                          <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{l.zip}</span>
                          <span className="flex items-center gap-1"><Clock className="h-3 w-3" />{new Date(l.createdAt).toLocaleDateString()}</span>
                          {l.timing && <span>{l.timing}</span>}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[10px] uppercase tracking-wider text-muted-foreground flex items-center gap-1 justify-end">
                          <LockIcon className="h-3 w-3" />Pros unlocked
                        </div>
                        <div className="font-black text-2xl" data-testid={`request-unlocks-${l.id}`}>
                          {l.unlockCount || 0}<span className="text-sm text-muted-foreground font-normal">/{l.maxUnlocks || 5}</span>
                        </div>
                        {!isClosed && l.slotsLeft > 0 && (
                          <div className="text-[10px] text-muted-foreground">{l.slotsLeft} slot{l.slotsLeft === 1 ? '' : 's'} left</div>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </TabsContent>

          {/* MOODBOARD */}
          <TabsContent value="moodboard" className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div>
                <h3 className="font-semibold flex items-center gap-2"><ImageIcon className="h-4 w-4" /> Inspiration moodboard</h3>
                <p className="text-xs text-muted-foreground">Collect ideas, share with your pros — {moodboard.length} saved</p>
              </div>
              <div className="flex items-center gap-2">
                <Select value={moodFilter} onValueChange={setMoodFilter}>
                  <SelectTrigger className="w-[150px] h-9" data-testid="moodboard-filter">
                    <Filter className="h-3 w-3 mr-1" />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All industries</SelectItem>
                    {MOOD_INDUSTRIES.map((c) => (
                      <SelectItem key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button onClick={openMoodCreate} className="btn-primary" data-testid="moodboard-add-btn">
                  <Plus className="h-4 w-4 mr-1" /> Add inspiration
                </Button>
              </div>
            </div>

            {filteredMood.length === 0 && (
              <Card className="p-10 text-center">
                <ImageIcon className="h-10 w-10 mx-auto mb-3 opacity-30" />
                <p className="text-sm text-muted-foreground mb-3">
                  {moodboard.length === 0 ? "Your moodboard is empty. Add your first inspiration." : "No items match this filter."}
                </p>
                <Button onClick={openMoodCreate} className="btn-primary"><Plus className="h-4 w-4 mr-1" /> Add inspiration</Button>
              </Card>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredMood.map((item) => (
                <Card key={item.id} className="overflow-hidden card-soft group" data-testid={`moodboard-item-${item.id}`}>
                  <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                    <img src={item.url} alt={item.title || 'inspiration'} className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      onError={(e) => { e.currentTarget.src = 'https://images.unsplash.com/photo-1505691938895-1758d7feb511?w=600&q=80'; }} />
                    <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Button size="icon" variant="secondary" className="h-8 w-8" onClick={() => openMoodEdit(item)} data-testid={`moodboard-edit-${item.id}`}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="icon" variant="destructive" className="h-8 w-8" onClick={() => deleteMood(item)} data-testid={`moodboard-delete-${item.id}`}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {item.industry && (
                      <Badge variant="secondary" className="absolute top-2 left-2 text-[10px] uppercase tracking-wide">{item.industry}</Badge>
                    )}
                  </div>
                  <div className="p-3">
                    <div className="font-medium text-sm truncate">{item.title || 'Untitled'}</div>
                    {item.note && <div className="text-xs text-muted-foreground mt-1 line-clamp-2">{item.note}</div>}
                  </div>
                </Card>
              ))}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      <ServiceRequestModal open={modalOpen} onOpenChange={setModalOpen} services={services} currentUser={user} currentProfile={profile} />

      {selectedLead && (
        <LeadDetailModal
          lead={selectedLead}
          onClose={() => setSelectedLead(null)}
          currentUser={user}
          services={services}
          onUpdated={(updated) => {
            if (updated === null) {
              // duplicate created — reload all leads
              loadAll(user);
            } else {
              // in-place update or cancel
              setLeads(prev => prev.map(l => l.id === updated.id ? { ...l, ...updated } : l));
              setSelectedLead(updated);
            }
          }}
        />
      )}

      {/* Moodboard add/edit modal */}
      <Dialog open={moodModalOpen} onOpenChange={setMoodModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{moodEditing ? 'Edit inspiration' : 'Add inspiration'}</DialogTitle>
            <DialogDescription>Paste an image URL and add a note for your pro.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Image URL</Label>
              <Input data-testid="mood-form-url" value={moodForm.url} onChange={(e) => setMoodForm({ ...moodForm, url: e.target.value })} placeholder="https://images.unsplash.com/..." />
            </div>
            {moodForm.url && /^https?:\/\//i.test(moodForm.url) && (
              <div className="aspect-video rounded-xl overflow-hidden bg-muted">
                <img src={moodForm.url} alt="preview" className="w-full h-full object-cover"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Title</Label>
                <Input data-testid="mood-form-title" value={moodForm.title} onChange={(e) => setMoodForm({ ...moodForm, title: e.target.value })} placeholder="e.g. Spa bathroom" />
              </div>
              <div>
                <Label>Industry</Label>
                <Select value={moodForm.industry} onValueChange={(v) => setMoodForm({ ...moodForm, industry: v })}>
                  <SelectTrigger data-testid="mood-form-industry"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {MOOD_INDUSTRIES.map((c) => (
                      <SelectItem key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label>Note</Label>
              <Textarea data-testid="mood-form-note" rows={3} value={moodForm.note} onChange={(e) => setMoodForm({ ...moodForm, note: e.target.value })} placeholder="What you love about this — colors, materials, layout..." />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoodModalOpen(false)}>Cancel</Button>
            <Button onClick={saveMood} className="btn-primary" data-testid="mood-form-save">{moodEditing ? 'Save changes' : 'Add to moodboard'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dispute modal */}
      <Dialog open={disputeModal} onOpenChange={setDisputeModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Help!</DialogTitle>
            <DialogDescription>Our team reviews help requests within 2 business days.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {disputeCases.length === 0 ? (
              <p role="status" className="text-sm text-muted-foreground">
                Help requests must be linked to a service request shared with a professional. You do not have an eligible request yet.
              </p>
            ) : (
              <>
                <div>
                  <Label>Service request</Label>
                  <Select
                    value={disputeForm.leadId}
                    onValueChange={leadId => {
                      const nextCase = disputeCases.find(item => item.lead.id === leadId);
                      setDisputeForm(form => ({ ...form, leadId, proId: nextCase?.proIds[0] || '' }));
                    }}
                  >
                    <SelectTrigger data-testid="dispute-lead-select"><SelectValue placeholder="Choose a request" /></SelectTrigger>
                    <SelectContent>
                      {disputeCases.map(({ lead }) => (
                        <SelectItem key={lead.id} value={lead.id}>
                          {(lead.serviceSlug || 'Service request').replace(/-/g, ' ')} · {new Date(lead.createdAt).toLocaleDateString()}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Professional</Label>
                  <Select
                    value={disputeForm.proId}
                    onValueChange={proId => setDisputeForm(form => ({ ...form, proId }))}
                    disabled={!selectedDisputeCase}
                  >
                    <SelectTrigger data-testid="dispute-pro-select"><SelectValue placeholder="Choose a professional" /></SelectTrigger>
                    <SelectContent>
                      {(selectedDisputeCase?.proIds || []).map(id => (
                        <SelectItem key={id} value={id}>
                          {disputeProNames[id] || `Professional ${id.slice(-6)}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}
            <div>
              <Label>Subject</Label>
              <Input
                maxLength={200}
                value={disputeForm.subject}
                onChange={e => setDisputeForm({ ...disputeForm, subject: e.target.value })}
                placeholder="e.g. Pro didn't complete the job"
                data-testid="dispute-subject"
              />
            </div>
            <div>
              <Label>Description</Label>
              <Textarea
                rows={4}
                maxLength={5000}
                value={disputeForm.description}
                onChange={e => setDisputeForm({ ...disputeForm, description: e.target.value })}
                placeholder="Describe the issue in detail..."
                data-testid="dispute-description"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDisputeModal(false)}>Cancel</Button>
            <Button onClick={submitDispute} className="btn-primary" disabled={disputeCases.length === 0}>Submit help request</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
