'use client';

import { useState, useEffect, useCallback } from 'react';
import MapView from '@/components/MapView';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { MapPin, Navigation, Lock, Eye, ExternalLink, ChevronDown, ChevronUp, Filter } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { ATLANTA_CENTER } from '@/lib/zips';
import { toast } from 'sonner';

export default function ProMapTab({ profile }) {
  const router = useRouter();
  const [viewMode, setViewMode]   = useState('jobs');    // 'jobs' | 'leads'
  const [locMode, setLocMode]     = useState('profile');
  const [center, setCenter]       = useState(null);
  const [jobs, setJobs]           = useState([]);
  const [leads, setLeads]         = useState([]);
  const [radius, setRadius]       = useState('15');
  const [skills, setSkills]       = useState('');
  const [svcFilter, setSvcFilter] = useState('');
  const [loading, setLoading]     = useState(false);
  const [revealTarget, setRevealTarget] = useState(null); // lead to confirm-reveal
  const [revealing, setRevealing] = useState(false);
  const [showFilter, setShowFilter] = useState(false);

  // `lead.service` may arrive as either a string (slug) or an enriched
  // object {id, slug, name, ...}. Normalise to a string for rendering & filtering.
  const serviceLabel = (l) => {
    const s = l?.service;
    if (typeof s === 'string') return s;
    if (s && typeof s === 'object') return s.name || s.slug || '';
    return l?.serviceSlug || '';
  };

  useEffect(() => {
    if (locMode === 'profile') {
      setCenter(profile?.lat && profile?.lng
        ? { lat: profile.lat, lng: profile.lng }
        : ATLANTA_CENTER);
    }
  }, [locMode, profile?.lat, profile?.lng]);

  const useCurrentLocation = () => {
    if (!navigator?.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      pos => { setCenter({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setLocMode('current'); },
      () => setLocMode('profile')
    );
  };

  const loadJobs = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    const p = new URLSearchParams({ proId: profile.id, radius });
    if (skills.trim()) p.set('skills', skills.trim().replace(/\s+/g, ','));
    const data = await fetch(`/api/map/jobs?${p}`).then(r => r.json()).catch(() => []);
    setJobs(Array.isArray(data) ? data : []);
    setLoading(false);
  }, [profile?.id, radius, skills]);

  const loadLeads = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    const p = new URLSearchParams({ proId: profile.id });
    const data = await fetch(`/api/leads?${p}`).then(r => r.json()).catch(() => ({}));
    const list = Array.isArray(data) ? data : (data.leads || []);
    setLeads(list);
    setLoading(false);
  }, [profile?.id]);

  useEffect(() => {
    if (viewMode === 'jobs') loadJobs();
    else loadLeads();
  }, [viewMode, loadJobs, loadLeads]);

  const confirmReveal = async () => {
    if (!revealTarget) return;
    setRevealing(true);
    try {
      const res = await fetch(`/api/leads/${revealTarget.id}/reveal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proId: profile.id }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || 'Could not reveal'); return; }
      toast.success('Lead revealed!');
      setRevealTarget(null);
      loadLeads();
    } catch { toast.error('Network error'); }
    finally { setRevealing(false); }
  };

  const lockedCount   = jobs.filter(j => j.location_locked).length;
  const unlockedCount = jobs.length - lockedCount;

  // Filter leads by service
  const filteredLeads = svcFilter
    ? leads.filter(l => serviceLabel(l).toLowerCase().includes(svcFilter.toLowerCase()))
    : leads;

  const revealedLeads = filteredLeads.filter(l => l.revealedBy?.includes?.(profile?.id));
  const lockedLeads   = filteredLeads.filter(l => !l.revealedBy?.includes?.(profile?.id));

  // Format leads as map jobs for MapView
  const leadsAsJobs = filteredLeads.map(l => ({
    id: l.id,
    lat: l.lat,
    lng: l.lng,
    title: serviceLabel(l) || 'Lead',
    location_locked: !l.revealedBy?.includes?.(profile?.id),
    zip: l.zip,
  }));

  return (
    <div className="space-y-3" data-testid="pro-map-tab">
      {/* View mode toggle */}
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <div className="flex rounded-lg overflow-hidden border text-xs">
          <button onClick={() => setViewMode('jobs')}
            className={`px-3 py-2 transition-colors ${viewMode === 'jobs' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
            data-testid="map-view-jobs">Jobs</button>
          <button onClick={() => setViewMode('leads')}
            className={`px-3 py-2 transition-colors ${viewMode === 'leads' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
            data-testid="map-view-leads">My Leads</button>
        </div>

        {/* Location + radius (common) */}
        <div className="flex flex-wrap gap-2 items-center">
          <div className="flex rounded-lg overflow-hidden border text-xs">
            <button onClick={() => setLocMode('profile')}
              className={`px-3 py-2 flex items-center gap-1.5 transition-colors ${locMode === 'profile' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
              data-testid="loc-mode-profile">
              <MapPin className="h-3.5 w-3.5" /> Profile address
            </button>
            <button onClick={useCurrentLocation}
              className={`px-3 py-2 flex items-center gap-1.5 transition-colors ${locMode === 'current' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
              data-testid="loc-mode-current">
              <Navigation className="h-3.5 w-3.5" /> My location
            </button>
          </div>

          {viewMode === 'jobs' && (
            <Select value={radius} onValueChange={setRadius}>
              <SelectTrigger className="w-28 h-9 text-xs" data-testid="pro-map-radius"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="5">5 miles</SelectItem>
                <SelectItem value="10">10 miles</SelectItem>
                <SelectItem value="20">20 miles</SelectItem>
              </SelectContent>
            </Select>
          )}

          {viewMode === 'jobs' && (
            <Input placeholder="Skills (e.g. plumbing)" className="h-9 text-xs w-44"
              value={skills} onChange={e => setSkills(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && loadJobs()}
              data-testid="pro-map-skills" />
          )}

          {viewMode === 'leads' && (
            <Input placeholder="Filter by service…" className="h-9 text-xs w-44"
              value={svcFilter} onChange={e => setSvcFilter(e.target.value)}
              data-testid="leads-svc-filter" />
          )}

          <Button size="sm" variant="outline" onClick={viewMode === 'jobs' ? loadJobs : loadLeads} disabled={loading} data-testid="pro-map-apply">
            {loading ? 'Loading…' : 'Refresh'}
          </Button>
        </div>
      </div>

      {/* Stats */}
      {viewMode === 'jobs' && (
        <div className="flex gap-2 flex-wrap text-xs text-muted-foreground">
          <span>{jobs.length} open job{jobs.length !== 1 ? 's' : ''}</span>
          <span className="text-green-600">{unlockedCount} unlocked</span>
          {lockedCount > 0 && <span className="flex items-center gap-0.5 text-amber-600"><Lock className="h-3 w-3" />{lockedCount} locked</span>}
        </div>
      )}
      {viewMode === 'leads' && (
        <div className="flex gap-2 flex-wrap text-xs text-muted-foreground">
          <span>{filteredLeads.length} lead{filteredLeads.length !== 1 ? 's' : ''}</span>
          <span className="text-green-600">{revealedLeads.length} revealed</span>
          {lockedLeads.length > 0 && <span className="flex items-center gap-0.5 text-amber-600"><Lock className="h-3 w-3" />{lockedLeads.length} locked</span>}
        </div>
      )}

      {/* Map */}
      <MapView
        center={center}
        pros={[]}
        jobs={viewMode === 'jobs' ? jobs : leadsAsJobs}
        ownPro={profile}
        radius={Number(radius)}
        height={440}
        onPickJob={() => viewMode === 'jobs' ? router.push('/pro/dashboard?tab=leads') : null}
      />

      {/* Leads list (only when in leads view) */}
      {viewMode === 'leads' && (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1" data-testid="leads-map-list">
          {filteredLeads.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">No leads to display.</p>}
          {filteredLeads.map(l => {
            const revealed = l.revealedBy?.includes?.(profile?.id);
            const addr = revealed
              ? [l.address, l.city, l.state, l.zip].filter(Boolean).join(', ')
              : `${l.city || l.zip || 'Nearby'} (locked)`;
            const mapsUrl = revealed && l.lat && l.lng
              ? `https://www.google.com/maps/dir/?api=1&destination=${l.lat},${l.lng}`
              : null;
            return (
              <Card key={l.id} className={`p-3 card-soft flex items-start gap-3 ${revealed ? '' : 'opacity-80'}`} data-testid={`map-lead-${l.id}`}>
                <div className={`p-1.5 rounded-full mt-0.5 ${revealed ? 'bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-400' : 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'}`}>
                  {revealed ? <Eye className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-medium text-sm truncate">{serviceLabel(l) || 'Service request'}</span>
                    <div className="flex gap-1.5 shrink-0">
                      {revealed && mapsUrl && (
                        <a href={mapsUrl} target="_blank" rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
                          data-testid={`lead-directions-${l.id}`}>
                          <Navigation className="h-3 w-3" />Get Directions (opens in a new tab)
                        </a>
                      )}
                      {!revealed && (
                        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setRevealTarget(l)} data-testid={`map-reveal-${l.id}`}>
                          <Eye className="h-3 w-3 mr-1" />Reveal
                        </Button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">{addr}</p>
                  {l.description && <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">{revealed ? l.description : l.description?.slice(0, 60) + '…'}</p>}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Reveal confirm dialog */}
      <Dialog open={!!revealTarget} onOpenChange={v => !v && setRevealTarget(null)}>
        <DialogContent data-testid="reveal-confirm-dialog">
          <DialogHeader>
            <DialogTitle>Reveal this lead?</DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-2">
            <p className="text-sm text-muted-foreground">
              Revealing this lead deducts <strong>1 credit</strong> from your wallet and gives you the client&apos;s full contact details.
            </p>
            {revealTarget && (
              <Card className="p-3 bg-muted/50">
                <div className="font-medium text-sm">{serviceLabel(revealTarget) || 'Service request'}</div>
                <div className="text-xs text-muted-foreground">{revealTarget.city || revealTarget.zip}</div>
                {revealTarget.description && <div className="text-xs mt-1 line-clamp-2">{revealTarget.description}</div>}
              </Card>
            )}
            <p className="text-xs text-muted-foreground">Current balance: <strong>{profile?.credits || 0} credits</strong></p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevealTarget(null)}>Cancel</Button>
            <Button className="btn-primary" onClick={confirmReveal} disabled={revealing} data-testid="confirm-reveal-btn">
              {revealing ? 'Revealing…' : 'Reveal (1 credit)'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
