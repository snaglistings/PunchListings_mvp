'use client';

import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Zap, Save, TrendingUp, Plus, X } from 'lucide-react';
import { toast } from 'sonner';

export default function AutoMatchSettings({ profile, services = [], analytics = null, onSaved }) {
  const initial = profile?.autoMatch || {};

  const [enabled, setEnabled]         = useState(!!initial.enabled);
  const [radiusMiles, setRadiusMiles] = useState(Number(initial.radiusMiles ?? 10));
  const [maxCost, setMaxCost]         = useState(Number(initial.maxCreditCost ?? 5));
  const [saving, setSaving]           = useState(false);

  const [profileSlugs, setProfileSlugs] = useState(
    Array.isArray(profile?.services) ? profile.services : []
  );
  const [matchSlugs, setMatchSlugs] = useState(() => {
    // Prefer the new `autoMatch.services` field; fall back to legacy
    // `autoMatch.skills` so pros loaded before the migration ran still see
    // their picks. Default to the pro's profile services.
    const fromServices = Array.isArray(initial.services) && initial.services.length ? initial.services : null;
    const fromSkills   = Array.isArray(initial.skills)   && initial.skills.length   ? initial.skills   : null;
    return fromServices || fromSkills || (Array.isArray(profile?.services) ? profile.services : []);
  });

  useEffect(() => {
    const am = profile?.autoMatch || {};
    setEnabled(!!am.enabled);
    setRadiusMiles(Number(am.radiusMiles ?? 10));
    setMaxCost(Number(am.maxCreditCost ?? 5));
    const ps = Array.isArray(profile?.services) ? profile.services : [];
    setProfileSlugs(ps);
    const fromServices = Array.isArray(am.services) && am.services.length ? am.services : null;
    const fromSkills   = Array.isArray(am.skills)   && am.skills.length   ? am.skills   : null;
    setMatchSlugs(fromServices || fromSkills || ps);
  }, [profile?.id]);

  const inProfile   = (slug) => profileSlugs.includes(slug);
  const inAutoMatch = (slug) => matchSlugs.includes(slug);

  const addService = (slug) => {
    setProfileSlugs((p) => [...p, slug]);
    setMatchSlugs((m) => (m.includes(slug) ? m : [...m, slug]));
  };

  const removeService = (slug) => {
    setProfileSlugs((p) => p.filter((s) => s !== slug));
    setMatchSlugs((m) => m.filter((s) => s !== slug));
  };

  const toggleAutoMatch = (slug) => {
    if (!inProfile(slug)) return;
    setMatchSlugs((m) =>
      m.includes(slug) ? m.filter((s) => s !== slug) : [...m, slug]
    );
  };

  const save = async () => {
    if (!profile?.id) return;
    setSaving(true);
    try {
      const res = await fetch('/api/pros/' + profile.id, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          services: profileSlugs,
          autoMatch: {
            enabled,
            radiusMiles: Number(radiusMiles) || 10,
            maxCreditCost: Number(maxCost) || 5,
            services: matchSlugs.filter((s) => profileSlugs.includes(s)),
          },
        }),
      });
      if (!res.ok) { toast.error('Failed to save'); return; }
      toast.success('Settings saved');
      onSaved && onSaved();
    } finally {
      setSaving(false);
    }
  };

  const am   = analytics?.autoMatch;
  const days = analytics?.range?.days || 30;

  const profileServices   = services.filter((s) => inProfile(s.slug));
  const availableServices = services.filter((s) => !inProfile(s.slug));

  const autoMatchCount = matchSlugs.filter((s) => profileSlugs.includes(s)).length;

  return (
    <Card className="p-5 card-soft" data-testid="automatch-card">
      {/* Header row */}
      <div className="flex items-start justify-between gap-3 mb-5 flex-wrap">
        <div>
          <h3 className="font-semibold flex items-center gap-2 text-base">
            <Zap className="h-4 w-4 text-primary" />
            Services &amp; Auto-match
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Manage services you offer and enable auto-match for instant lead delivery.
          </p>
        </div>
        <label
          className="flex items-center gap-2 cursor-pointer select-none"
          data-testid="automatch-toggle"
        >
          <span className="text-xs text-muted-foreground">
            {enabled ? 'Auto-match on' : 'Auto-match off'}
          </span>
          <button
            role="switch"
            aria-checked={enabled}
            onClick={() => setEnabled((v) => !v)}
            className={
              'inline-flex h-6 w-11 rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-primary ' +
              (enabled ? 'bg-primary' : 'bg-muted')
            }
          >
            <span
              className={
                'h-5 w-5 m-0.5 rounded-full bg-white shadow transition-transform ' +
                (enabled ? 'translate-x-5' : 'translate-x-0')
              }
            />
          </button>
        </label>
      </div>

      {/* Analytics KPI */}
      {am && (
        <div
          className="flex items-center gap-3 rounded-xl border p-3 mb-5 bg-primary/5"
          data-testid="automatch-earnings"
        >
          <div className="h-9 w-9 rounded-lg flex items-center justify-center shrink-0 bg-primary/15 text-primary">
            <TrendingUp className="h-4 w-4" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">
              Auto-match earnings &middot; last {days}d
            </div>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="text-xl font-black" data-testid="automatch-bonus-total">
                +{am.bonusTotal.toFixed(2)}{' '}
                <span className="text-xs font-medium text-muted-foreground">credits</span>
              </span>
              <span className="text-xs text-muted-foreground">&middot;</span>
              <span
                className="text-xs text-muted-foreground"
                data-testid="automatch-match-count"
              >
                {am.matchCount} {am.matchCount === 1 ? 'auto-match' : 'auto-matches'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Range settings */}
      <div
        className={
          'grid sm:grid-cols-2 gap-4 mb-5 ' +
          (enabled ? '' : 'opacity-50 pointer-events-none')
        }
      >
        <div>
          <Label className="text-xs">Radius (miles)</Label>
          <Input
            type="number"
            min={1}
            max={100}
            value={radiusMiles}
            onChange={(e) => setRadiusMiles(e.target.value)}
            data-testid="automatch-radius"
          />
          <p className="text-[10px] text-muted-foreground mt-1">
            Only match leads within this distance.
          </p>
        </div>
        <div>
          <Label className="text-xs">Max credit cost per lead</Label>
          <Input
            type="number"
            min={1}
            max={50}
            value={maxCost}
            onChange={(e) => setMaxCost(e.target.value)}
            data-testid="automatch-maxcost"
          />
          <p className="text-[10px] text-muted-foreground mt-1">
            Skip leads that cost more than this.
          </p>
        </div>
      </div>

      {/* Services in profile */}
      <div className="space-y-3">
        <div>
          <Label className="text-sm font-semibold">Services you offer</Label>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Tap the lightning bolt to enable auto-match per service &middot; X to remove from profile.
          </p>
        </div>

        {profileServices.length === 0 ? (
          <p className="text-xs text-muted-foreground py-3 text-center border-2 border-dashed rounded-xl">
            No services added yet. Add services below.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2" data-testid="profile-services-list">
            {profileServices.map((s) => {
              const amOn = inAutoMatch(s.slug);
              return (
                <div
                  key={s.slug}
                  className={
                    'flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-full border text-xs font-medium transition-colors ' +
                    (amOn && enabled
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border bg-muted/40 text-foreground')
                  }
                  data-testid={'service-chip-' + s.slug}
                >
                  <span>{s.name}</span>
                  <button
                    onClick={() => toggleAutoMatch(s.slug)}
                    title={amOn ? 'Disable auto-match' : 'Enable auto-match'}
                    className={
                      'h-5 w-5 rounded-full flex items-center justify-center transition-colors ' +
                      (amOn && enabled
                        ? 'bg-primary text-white'
                        : 'bg-muted text-muted-foreground hover:bg-primary/20 hover:text-primary')
                    }
                    data-testid={'automatch-toggle-' + s.slug}
                  >
                    <Zap className="h-2.5 w-2.5" />
                  </button>
                  <button
                    onClick={() => removeService(s.slug)}
                    title="Remove from profile"
                    className="h-5 w-5 rounded-full flex items-center justify-center bg-muted text-muted-foreground hover:bg-destructive/15 hover:text-destructive transition-colors"
                    data-testid={'service-remove-' + s.slug}
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {availableServices.length > 0 && (
          <div>
            <Label className="text-xs text-muted-foreground">Add more services</Label>
            <div
              className="flex flex-wrap gap-1.5 mt-1.5"
              data-testid="available-services-list"
            >
              {availableServices.map((s) => (
                <button
                  key={s.slug}
                  onClick={() => addService(s.slug)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-full border border-dashed border-border text-xs text-muted-foreground hover:border-primary hover:text-primary hover:bg-primary/5 transition-colors"
                  data-testid={'service-add-' + s.slug}
                >
                  <Plus className="h-2.5 w-2.5" />
                  {s.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between mt-5 pt-4 border-t">
        <p className="text-[11px] text-muted-foreground">
          {autoMatchCount} service{autoMatchCount !== 1 ? 's' : ''} auto-matched
          &nbsp;&middot;&nbsp;{profileSlugs.length} in profile
        </p>
        <Button
          onClick={save}
          disabled={saving}
          className="btn-primary"
          data-testid="automatch-save"
        >
          <Save className="h-4 w-4 mr-1.5" />
          {saving ? 'Saving…' : 'Save settings'}
        </Button>
      </div>
    </Card>
  );
}
