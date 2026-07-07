'use client';
/**
 * /pro/leads-filter — manage which services drive Leads visibility and auto-match.
 * Saves selections into pro_profiles.autoMatch.services via existing PUT /api/pros/[id].
 * Selecting a service also adds its parent industry to pro.services (parent propagation).
 */
import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { ArrowLeft, Save, Filter, Search } from 'lucide-react';
import { toast } from 'sonner';

export default function LeadsFilterPage() {
  const router = useRouter();
  const [profile, setProfile] = useState(null);
  const [industries, setIndustries] = useState([]);   // [{ id, name, slug, services: [...] }]
  const [selected, setSelected] = useState(new Set());
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const p = JSON.parse(localStorage.getItem('pl_profile') || 'null');
    const u = JSON.parse(localStorage.getItem('pl_user') || 'null');
    if (!u || u.role !== 'pro' || !p?.id) { router.push('/pro/login'); return; }
    setProfile(p);
    // Init selected from existing auto-match services (with legacy fallback to skills)
    const am = p.autoMatch || {};
    const existing = Array.isArray(am.services) && am.services.length
      ? am.services
      : (Array.isArray(am.skills) ? am.skills : []);
    setSelected(new Set(existing));
    loadIndustries();
  }, []); // eslint-disable-line

  const loadIndustries = useCallback(async () => {
    const p = JSON.parse(localStorage.getItem('pl_profile') || 'null');
    const profileServiceSlugs = Array.isArray(p?.services) ? p.services : [];

    const [svcRes, catRes] = await Promise.all([
      fetch('/api/services').then(r => r.json()),
      fetch('/api/industries').then(r => r.json()).catch(() => []),
    ]);
    const svcs = Array.isArray(svcRes) ? svcRes : [];
    const cats = Array.isArray(catRes) ? catRes : [];

    // Filter to only services the pro has added to their profile
    const mySvcs = profileServiceSlugs.length > 0
      ? svcs.filter(s => profileServiceSlugs.includes(s.slug))
      : svcs;   // fallback: show all if profile has none yet

    // Group by industrySlug (use name from industries list)
    const catMap = {};
    for (const s of mySvcs) {
      const catSlug = s.industrySlug || 'other';
      const cat = cats.find(c => c.slug === catSlug);
      const catId = catSlug;
      if (!catMap[catId]) catMap[catId] = { id: catId, name: cat?.name || 'Other', slug: catSlug, services: [] };
      catMap[catId].services.push(s);
    }
    setIndustries(Object.values(catMap).filter(c => c.services.length > 0));
  }, []);

  const toggle = (slug, industrySlug) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(slug)) {
        next.delete(slug);
      } else {
        next.add(slug);
        // Parent industry propagation
        if (industrySlug) next.add(industrySlug);
      }
      return next;
    });
  };

  const toggleAll = (cat) => {
    const slugs = cat.services.map(s => s.slug);
    const allOn = slugs.every(s => selected.has(s));
    setSelected(prev => {
      const next = new Set(prev);
      if (allOn) {
        slugs.forEach(s => next.delete(s));
      } else {
        slugs.forEach(s => next.add(s));
        if (cat.slug) next.add(cat.slug);
      }
      return next;
    });
  };

  const save = async () => {
    if (!profile?.id) return;
    setSaving(true);
    try {
      const slugs = Array.from(selected);
      // Update autoMatch.services on pro profile
      const res = await fetch('/api/pros/' + profile.id, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          autoMatch: { ...(profile.autoMatch || {}), services: slugs },
          services: slugs,  // also update the pro's service offerings
        }),
      });
      if (!res.ok) { const e = await res.json(); toast.error(e.error || 'Failed'); return; }
      const updated = await res.json();
      const np = updated.pro || updated;
      setProfile(np);
      localStorage.setItem('pl_profile', JSON.stringify(np));
      toast.success('Service filter saved!');
    } catch { toast.error('Network error'); }
    finally { setSaving(false); }
  };

  const q = query.toLowerCase();
  const filtered = q
    ? industries.map(c => ({ ...c, services: c.services.filter(s => s.name.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)) })).filter(c => c.services.length > 0)
    : industries;

  return (
    <div className="min-h-screen">
      <Header />
      <div className="container mx-auto px-4 py-6 max-w-3xl">
        <div className="flex items-center gap-2 mb-5">
          <Button variant="ghost" size="sm" onClick={() => router.push('/pro/dashboard')} data-testid="back-btn">
            <ArrowLeft className="h-4 w-4 mr-1" />Dashboard
          </Button>
        </div>

        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><Filter className="h-5 w-5 text-primary" />Services Filter</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Choose which services to show in your leads feed and auto-match</p>
          </div>
          <Button className="btn-primary" onClick={save} disabled={saving} data-testid="save-filter-btn">
            <Save className="h-4 w-4 mr-1" />{saving ? 'Saving…' : 'Save filter'}
          </Button>
        </div>

        <div className="mb-3 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{selected.size}</span> services selected
        </div>

        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search services…" value={query} onChange={e => setQuery(e.target.value)} data-testid="filter-search" />
        </div>

        <div className="space-y-4" data-testid="filter-industries">
          {filtered.map(cat => (
            <Card key={cat.id} className="p-4 card-soft" data-testid={`cat-${cat.slug}`}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold">{cat.name}</h3>
                <Button size="sm" variant="outline" className="text-xs h-7" onClick={() => toggleAll(cat)} data-testid={`cat-toggle-all-${cat.slug}`}>
                  {cat.services.every(s => selected.has(s.slug)) ? 'Deselect all' : 'Select all'}
                </Button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {cat.services.map(svc => (
                  <div key={svc.id} className="flex items-center gap-2" data-testid={`svc-${svc.slug}`}>
                    <Checkbox
                      id={`svc-${svc.id}`}
                      checked={selected.has(svc.slug)}
                      onCheckedChange={() => toggle(svc.slug, cat.slug)}
                    />
                    <Label htmlFor={`svc-${svc.id}`} className="text-sm cursor-pointer leading-tight">{svc.name}</Label>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>

        {filtered.length === 0 && (
          <Card className="p-10 text-center">
            <p className="text-muted-foreground">No services match your search.</p>
          </Card>
        )}
      </div>
    </div>
  );
}
