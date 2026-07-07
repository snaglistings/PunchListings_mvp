'use client';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { Plus, Pencil, Trash2, RefreshCw, Loader2, Tag, ArrowUp, ArrowDown, Eye, EyeOff, Upload, Download, Wrench } from 'lucide-react';

const EMPTY = { name: '', slug: '', serviceSlug: '' };
const slugify = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const byOrder = (a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.name.localeCompare(b.name);

export default function SkillManagementTab({ adminId }) {
  const [skills, setSkills] = useState([]);
  const [services, setServices] = useState([]);
  const [industries, setIndustries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [serviceFilter, setServiceFilter] = useState('all');

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);

  const token = () => (typeof window === 'undefined' ? '' : localStorage.getItem('pl_token') || '');
  const authHeaders = (extra = {}) => ({ Authorization: `Bearer ${token()}`, 'x-actor-id': adminId, ...extra });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [skRes, svcRes, indRes] = await Promise.all([
        fetch('/api/admin/skills', { headers: authHeaders() }).then(r => r.json()).catch(() => []),
        fetch('/api/admin/services', { headers: { 'x-actor-id': adminId } }).then(r => r.json()).catch(() => []),
        fetch('/api/admin/industries', { headers: authHeaders() }).then(r => r.json()).catch(() => []),
      ]);
      setSkills(Array.isArray(skRes) ? skRes : []);
      setServices(Array.isArray(svcRes) ? svcRes.sort(byOrder) : []);
      setIndustries(Array.isArray(indRes) ? indRes : []);
    } catch { toast.error('Failed to load skills'); }
    finally { setLoading(false); }
  }, [adminId]);

  useEffect(() => { load(); }, [load]);

  const svcBySlug = useMemo(() => Object.fromEntries(services.map(s => [s.slug, s])), [services]);
  const indBySlug = useMemo(() => Object.fromEntries(industries.map(i => [i.slug, i])), [industries]);

  const patchSkill = (id, body) => fetch(`/api/admin/skills/${id}`, {
    method: 'PATCH', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body),
  });

  // ── CRUD ──────────────────────────────────────────────────────────────
  const openCreate = () => { setEditing(null); setForm({ ...EMPTY, serviceSlug: serviceFilter !== 'all' ? serviceFilter : (services[0]?.slug || '') }); setOpen(true); };
  const openEdit = (s) => { setEditing(s); setForm({ name: s.name, slug: s.slug, serviceSlug: s.serviceSlug || '' }); setOpen(true); };

  const save = async () => {
    if (!form.name.trim() || !form.slug.trim()) { toast.error('Name and slug are required'); return; }
    if (!form.serviceSlug) { toast.error('Each skill must belong to a service'); return; }
    setSaving(true);
    try {
      const url = editing ? `/api/admin/skills/${editing.id}` : '/api/admin/skills';
      const method = editing ? 'PATCH' : 'POST';
      const res = await fetch(url, { method, headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(form) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error || 'Failed'); return; }
      toast.success(editing ? 'Skill updated' : 'Skill created');
      setOpen(false); load();
    } finally { setSaving(false); }
  };

  const remove = async (s) => {
    if (!confirm(`Deactivate skill "${s.name}"? Use export beforehand if you want a backup.`)) return;
    const res = await fetch(`/api/admin/skills/${s.id}`, { method: 'DELETE', headers: authHeaders() });
    if (res.ok) { toast.success('Skill deactivated'); load(); }
    else toast.error('Failed');
  };

  const toggleActive = async (s) => {
    const res = await patchSkill(s.id, { active: s.active === false });
    if (res.ok) { toast.success(s.active === false ? 'Skill activated' : 'Skill deactivated'); load(); }
    else toast.error('Failed');
  };

  const move = async (s, dir, siblings) => {
    const sibs = [...siblings].sort(byOrder);
    const i = sibs.findIndex(x => x.id === s.id);
    if (i + dir < 0 || i + dir >= sibs.length) return;
    const reordered = [...sibs];
    [reordered[i], reordered[i + dir]] = [reordered[i + dir], reordered[i]];
    await Promise.all(reordered.map((x, idx) => ((x.displayOrder ?? -1) === idx ? null : patchSkill(x.id, { displayOrder: idx }))).filter(Boolean));
    load();
  };

  // ── Import / Export ─────────────────────────────────────────────────
  const runImport = async () => {
    const text = importText.trim();
    if (!text) { toast.error('Paste CSV or JSON first'); return; }
    setImporting(true); setImportResult(null);
    try {
      const isJson = /^[[{]/.test(text);
      const res = await fetch('/api/admin/import-skills', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': isJson ? 'application/json' : 'text/csv' }),
        body: text,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error || 'Import failed'); setImportResult(data); return; }
      setImportResult(data);
      toast.success(`Imported: ${data.inserted || 0} new, ${data.updated || 0} updated`);
      load();
    } finally { setImporting(false); }
  };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportText(await file.text());
  };

  const exportCsv = async () => {
    try {
      const res = await fetch('/api/admin/skills?format=csv', { headers: authHeaders() });
      if (!res.ok) { toast.error('Export failed'); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'skills-export.csv'; a.click();
      URL.revokeObjectURL(url);
    } catch { toast.error('Export failed'); }
  };

  // ── Grouping ─────────────────────────────────────────────────────────
  const filtered = skills.filter(s => {
    if (serviceFilter !== 'all' && s.serviceSlug !== serviceFilter) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return s.name.toLowerCase().includes(q) || (s.slug || '').includes(q);
  });
  const grouped = {};
  for (const s of filtered) (grouped[s.serviceSlug || '__none__'] ||= []).push(s);
  const groupSlugs = Object.keys(grouped).sort((a, b) => {
    const sa = svcBySlug[a], sb = svcBySlug[b];
    return (sa?.displayOrder ?? 999) - (sb?.displayOrder ?? 999) || (sa?.name || a).localeCompare(sb?.name || b);
  });

  return (
    <div className="space-y-4" data-testid="admin-skills-tab">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="flex items-center gap-2 flex-1 min-w-0 flex-wrap">
          <Input className="max-w-xs h-8 text-sm" placeholder="Search skills…" value={search} onChange={e => setSearch(e.target.value)} data-testid="skills-search" />
          <Select value={serviceFilter} onValueChange={setServiceFilter}>
            <SelectTrigger className="h-8 w-56 text-sm" data-testid="skills-service-filter"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All services</SelectItem>
              {services.map(s => <SelectItem key={s.id} value={s.slug}>{s.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground whitespace-nowrap">{filtered.length} skills</span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading} data-testid="skills-refresh"><RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />Refresh</Button>
          <Button variant="outline" size="sm" onClick={exportCsv} data-testid="skills-export-btn"><Download className="h-3.5 w-3.5 mr-1.5" />Export</Button>
          <Button variant="outline" size="sm" onClick={() => { setImportText(''); setImportResult(null); setImportOpen(true); }} data-testid="skills-import-btn"><Upload className="h-3.5 w-3.5 mr-1.5" />Import</Button>
          <Button size="sm" className="btn-primary" onClick={openCreate} disabled={services.length === 0} data-testid="skills-add-btn"><Plus className="h-3.5 w-3.5 mr-1.5" />Add skill</Button>
        </div>
      </div>

      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {Array(6).fill(0).map((_, i) => <Card key={i} className="p-4 h-20 animate-pulse bg-muted/40" />)}
        </div>
      ) : groupSlugs.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground text-sm">No skills found</div>
      ) : (
        <div className="space-y-4">
          {groupSlugs.map(slug => {
            const svc = svcBySlug[slug];
            const ind = svc ? indBySlug[svc.industrySlug] : null;
            const list = grouped[slug].sort(byOrder);
            return (
              <div key={slug} data-testid={`skills-group-${slug}`}>
                <div className="flex items-center gap-2 mb-2">
                  <Wrench className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="font-semibold text-sm">{svc?.name || slug}</span>
                  {ind && <span className="text-[11px] text-muted-foreground">· {ind.name}</span>}
                  <Badge variant="outline" className="text-[10px]">{list.length}</Badge>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {list.map((s, i) => (
                    <Card key={s.id} className={`px-3 py-2 card-soft flex items-center justify-between gap-2 ${s.active === false ? 'opacity-50' : ''}`} data-testid={`skill-card-${s.slug}`}>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-sm truncate">{s.name}</span>
                          {s.active === false && <Badge variant="destructive" className="text-[9px] px-1 py-0">off</Badge>}
                        </div>
                        <div className="flex items-center gap-1 text-[11px] text-muted-foreground"><Tag className="h-2.5 w-2.5" /><code className="truncate">{s.slug}</code></div>
                      </div>
                      <div className="flex items-center shrink-0">
                        <Button variant="ghost" size="icon" className="h-6 w-6" disabled={i === 0} onClick={() => move(s, -1, list)} title="Move up" data-testid={`skill-up-${s.slug}`}><ArrowUp className="h-3 w-3" /></Button>
                        <Button variant="ghost" size="icon" className="h-6 w-6" disabled={i === list.length - 1} onClick={() => move(s, 1, list)} title="Move down" data-testid={`skill-down-${s.slug}`}><ArrowDown className="h-3 w-3" /></Button>
                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => toggleActive(s)} title={s.active === false ? 'Activate' : 'Deactivate'} data-testid={`skill-toggle-${s.slug}`}>{s.active === false ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}</Button>
                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => openEdit(s)} title="Edit" data-testid={`skill-edit-${s.slug}`}><Pencil className="h-3 w-3" /></Button>
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:text-destructive" onClick={() => remove(s)} title="Deactivate" data-testid={`skill-delete-${s.slug}`}><Trash2 className="h-3 w-3" /></Button>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── SKILL DIALOG ──────────────────────────────────────────────── */}
      <Dialog open={open} onOpenChange={v => !v && setOpen(false)}>
        <DialogContent data-testid="skill-dialog">
          <DialogHeader><DialogTitle>{editing ? 'Edit skill' : 'Add skill'}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Name *</Label>
                <Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value, slug: editing ? f.slug : slugify(e.target.value) }))} data-testid="skill-name-input" />
              </div>
              <div>
                <Label>Slug *</Label>
                <Input value={form.slug} onChange={e => setForm(f => ({ ...f, slug: e.target.value }))} data-testid="skill-slug-input" />
              </div>
            </div>
            <div>
              <Label>Service * <span className="text-[11px] text-muted-foreground font-normal">(changing this moves the skill)</span></Label>
              <Select value={form.serviceSlug || ''} onValueChange={v => setForm(f => ({ ...f, serviceSlug: v }))}>
                <SelectTrigger data-testid="skill-service-select"><SelectValue placeholder="Select a service…" /></SelectTrigger>
                <SelectContent>
                  {services.map(s => <SelectItem key={s.id} value={s.slug} data-testid={`skill-service-option-${s.slug}`}>{s.name}{indBySlug[s.industrySlug] ? ` · ${indBySlug[s.industrySlug].name}` : ''}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button className="btn-primary" onClick={save} disabled={saving} data-testid="skill-save-btn">
              {saving ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}{editing ? 'Save changes' : 'Create skill'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── IMPORT DIALOG ─────────────────────────────────────────────── */}
      <Dialog open={importOpen} onOpenChange={v => !v && setImportOpen(false)}>
        <DialogContent data-testid="skill-import-dialog">
          <DialogHeader>
            <DialogTitle>Bulk import skills</DialogTitle>
            <DialogDescription>
              Paste CSV (columns: name, serviceSlug, slug, displayOrder, active) or a JSON array. Existing skills are matched by slug and updated; unknown serviceSlug rows are reported and skipped.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input type="file" accept=".csv,.json,text/csv,application/json" onChange={onFile} data-testid="skill-import-file" />
            <Textarea rows={9} className="font-mono text-xs" placeholder={'name,serviceSlug,slug\nDrywall Repair,general-contracting-remodeling,drywall-repair'} value={importText} onChange={e => setImportText(e.target.value)} data-testid="skill-import-text" />
            {importResult && (
              <div className="text-xs bg-muted/50 rounded-md p-2 space-y-1" data-testid="skill-import-result">
                <div>Received: {importResult.received ?? 0} · Inserted: {importResult.inserted ?? 0} · Updated: {importResult.updated ?? 0}</div>
                {Array.isArray(importResult.errors) && importResult.errors.length > 0 && (
                  <div className="text-destructive">Skipped {importResult.errors.length}: {importResult.errors.slice(0, 3).map(e => e.reason || e).join('; ')}{importResult.errors.length > 3 ? '…' : ''}</div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)}>Close</Button>
            <Button className="btn-primary" onClick={runImport} disabled={importing} data-testid="skill-import-run">
              {importing ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Upload className="h-4 w-4 mr-1.5" />}Import
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
