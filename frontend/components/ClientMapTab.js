'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import MapView from '@/components/MapView';
import { safeMapAvatar } from '@/lib/map-avatar-safety.mjs';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Star, Briefcase, Plus } from 'lucide-react';

export default function ClientMapTab({ user, onNewRequest }) {
  const router                    = useRouter();
  const [pros, setPros]           = useState([]);
  const [jobs, setJobs]           = useState([]);
  const [center, setCenter]       = useState(null);
  const [radius, setRadius]       = useState('15');
  const [skills, setSkills]       = useState('');
  const [selectedPro, setSelected] = useState(null);

  const load = async () => {
    const proParams = new URLSearchParams({ radius });
    if (skills.trim()) proParams.set('service', skills.split(',')[0].trim());
    const [prosRes, jobsRes] = await Promise.all([
      fetch(`/api/pros?${proParams}`).then(r => r.json()).catch(() => ({ pros: [] })),
      user?.id
        ? fetch(`/api/jobs?clientId=${user.id}`).then(r => r.json()).catch(() => [])
        : Promise.resolve([]),
    ]);
    const proList = prosRes.pros || [];
    setPros(proList);
    setCenter(prosRes.center || null);
    setJobs(Array.isArray(jobsRes) ? jobsRes : []);
  };

  useEffect(() => { load(); }, [radius, user?.id]);  // eslint-disable-line

  return (
    <div className="flex flex-col lg:flex-row gap-3" style={{ minHeight: 540 }} data-testid="client-map-tab">

      {/* ── LEFT: Pros list ─────────────────────────────────── */}
      <div className="w-full lg:w-60 shrink-0 flex flex-col gap-2">
        {/* Filters */}
        <div className="flex gap-1.5">
          <Select value={radius} onValueChange={v => setRadius(v)}>
            <SelectTrigger className="h-8 text-xs flex-1" data-testid="client-map-radius">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="5">5 mi</SelectItem>
              <SelectItem value="10">10 mi</SelectItem>
              <SelectItem value="20">20 mi</SelectItem>
            </SelectContent>
          </Select>
          <Input
            placeholder="Skills…"
            className="h-8 text-xs flex-1"
            value={skills}
            onChange={e => setSkills(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && load()}
            data-testid="client-map-skills"
          />
        </div>

        <div className="text-xs text-muted-foreground">{pros.length} pros nearby · map pins approximate service areas</div>

        {/* Scrollable list */}
        <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5 max-h-[460px]" data-testid="client-pros-list">
          {pros.map(p => (
            <button
              key={p.id}
              onClick={() => { setSelected(p); if(Number.isFinite(p.lat)&&Number.isFinite(p.lng))setCenter({ lat: p.lat, lng: p.lng }); }}
              className={`w-full text-left p-2.5 rounded-xl border transition-colors
                ${selectedPro?.id === p.id ? 'bg-primary/10 border-primary/40' : 'hover:bg-muted/60'}`}
              data-testid={`client-pro-item-${p.id}`}
            >
              <div className="flex items-center gap-2">
                {safeMapAvatar(p.avatarUrl) ? <img src={safeMapAvatar(p.avatarUrl)} alt="" className="h-9 w-9 rounded-lg object-cover shrink-0" /> : <span aria-hidden="true" className="h-9 w-9 rounded-lg bg-muted shrink-0" />}
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{p.businessName}</div>
                  <div className="text-[10px] text-muted-foreground flex items-center gap-1">
                    <Star className="h-2.5 w-2.5 fill-yellow-400 text-yellow-400" />
                    {p.rating?.toFixed(1)} · {p.distanceMiles} mi
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* ── CENTER: Map ─────────────────────────────────────── */}
      <div className="flex-1 min-w-0 min-h-[360px]">
        <MapView
          center={center}
          pros={pros}
          jobs={[]}
          radius={Number(radius)}
          height={520}
          onPickPro={p => { setSelected(p); router.push('/pro/' + p.id); }}
        />
      </div>

      {/* ── RIGHT: Job cards ─────────────────────────────────── */}
      <div className="w-full lg:w-52 shrink-0 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
            <Briefcase className="h-3.5 w-3.5" /> My jobs
          </div>
          {onNewRequest && (
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onNewRequest}>
              <Plus className="h-3.5 w-3.5 mr-0.5" /> New
            </Button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto space-y-1.5 max-h-[470px]" data-testid="client-jobs-list">
          {jobs.length === 0 && (
            <div className="text-xs text-muted-foreground py-6 text-center">
              No jobs yet.
              {onNewRequest && (
                <button className="block mx-auto mt-1 underline" onClick={onNewRequest}>Post one →</button>
              )}
            </div>
          )}
          {jobs.map(j => (
            <Card key={j.id} className="p-3 card-soft" data-testid={`client-job-card-${j.id}`}>
              <div className="text-xs font-semibold truncate">{j.title}</div>
              <div className="flex flex-wrap gap-1 mt-1">
                {(j.skills || []).slice(0, 2).map(s => (
                  <Badge key={s} variant="secondary" className="text-[9px] px-1">{s}</Badge>
                ))}
              </div>
              <div className="flex items-center justify-between mt-1.5">
                <Badge
                  variant={j.status === 'open' ? 'default' : 'secondary'}
                  className="text-[9px]"
                >{j.status}</Badge>
                <span className="text-[10px] text-muted-foreground">{j.budget || '—'}</span>
              </div>
            </Card>
          ))}
        </div>
      </div>

    </div>
  );
}
