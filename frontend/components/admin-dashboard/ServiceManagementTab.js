'use client';
import { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { Plus, Pencil, Trash2, RefreshCw, Loader2, Tag, DollarSign, FolderPlus, Folder, ArrowUp, ArrowDown, Eye, EyeOff } from 'lucide-react';
import { SERVICE_ICON_NAMES, INDUSTRY_ICON_NAMES } from '@/lib/service-icons';

const EMPTY_SVC = { name: '', slug: '', desc: '', icon: 'Wrench', creditCost: 5, industrySlug: '' };
const EMPTY_CAT = { name: '', slug: '', desc: '', icon: 'Grid' };

const slugify = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const byOrder = (a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.name.localeCompare(b.name);

export default function ServiceManagementTab({ adminId }) {
  const [services, setServices] = useState([]);
  const [industries, setIndustries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  // Service dialog
  const [svcOpen, setSvcOpen] = useState(false);
  const [svcEditing, setSvcEditing] = useState(null);
  const [svcForm, setSvcForm] = useState(EMPTY_SVC);
  const [svcSaving, setSvcSaving] = useState(false);

  // Industry dialog
  const [catOpen, setCatOpen] = useState(false);
  const [catEditing, setCatEditing] = useState(null);
  const [catForm, setCatForm] = useState(EMPTY_CAT);
  const [catSaving, setCatSaving] = useState(false);

  const adminToken = () => (typeof window === 'undefined' ? '' : localStorage.getItem('pl_token') || '');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = typeof window === 'undefined' ? '' : localStorage.getItem('pl_token') || '';
      const [svcRes, catRes] = await Promise.all([
        fetch('/api/admin/services', { headers: { 'x-actor-id': adminId } }).then(r => r.json()).catch(() => []),
        fetch('/api/admin/industries', { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json()).catch(() => []),
      ]);
      setServices(Array.isArray(svcRes) ? svcRes : []);
      setIndustries(Array.isArray(catRes) ? catRes.sort(byOrder) : []);
    } catch { toast.error('Failed to load services'); }
    finally { setLoading(false); }
  }, [adminId]);

  useEffect(() => { load(); }, [load]);

  // ── Service handlers ─────────────────────────────────────────────────
  const openSvcCreate = () => { setSvcEditing(null); setSvcForm(EMPTY_SVC); setSvcOpen(true); };
  const openSvcEdit = (s) => { setSvcEditing(s); setSvcForm({ name: s.name, slug: s.slug, desc: s.desc || '', icon: s.icon || 'Wrench', creditCost: s.creditCost ?? 5, industrySlug: s.industrySlug || '' }); setSvcOpen(true); };

  const patchSvc = (id, body) => fetch(`/api/admin/services/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', 'x-actor-id': adminId }, body: JSON.stringify(body),
  });

  const saveSvc = async () => {
    if (!svcForm.name.trim() || !svcForm.slug.trim()) { toast.error('Name and slug are required'); return; }
    if (!svcForm.industrySlug) { toast.error('Each service must belong to a industry'); return; }
    setSvcSaving(true);
    try {
      const url = svcEditing ? `/api/admin/services/${svcEditing.id}` : '/api/admin/services';
      const method = svcEditing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-actor-id': adminId },
        body: JSON.stringify(svcForm),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || 'Failed'); return; }
      toast.success(svcEditing ? 'Service updated' : 'Service created');
      setSvcOpen(false); load();
    } finally { setSvcSaving(false); }
  };

  const removeSvc = async (s) => {
    if (!confirm(`Deactivate "${s.name}"? It will no longer appear for new leads.`)) return;
    const res = await fetch(`/api/admin/services/${s.id}`, { method: 'DELETE', headers: { 'x-actor-id': adminId } });
    if (res.ok) { toast.success('Service deactivated'); load(); }
    else toast.error('Failed');
  };

  const toggleSvcActive = async (s) => {
    const res = await patchSvc(s.id, { active: s.active === false });
    if (res.ok) { toast.success(s.active === false ? 'Service activated' : 'Service deactivated'); load(); }
    else toast.error('Failed');
  };

  const moveSvc = async (s, dir) => {
    const sibs = services.filter(x => (x.industrySlug || '') === (s.industrySlug || '')).sort(byOrder);
    const i = sibs.findIndex(x => x.id === s.id);
    if (i + dir < 0 || i + dir >= sibs.length) return;
    const reordered = [...sibs];
    [reordered[i], reordered[i + dir]] = [reordered[i + dir], reordered[i]];
    await Promise.all(reordered.map((x, idx) => ((x.displayOrder ?? -1) === idx ? null : patchSvc(x.id, { displayOrder: idx }))).filter(Boolean));
    load();
  };

  // ── Industry handlers ────────────────────────────────────────────────
  const putCat = (body) => fetch('/api/admin/industries', {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken()}` }, body: JSON.stringify(body),
  });

  const openCatCreate = () => { setCatEditing(null); setCatForm(EMPTY_CAT); setCatOpen(true); };
  const openCatEdit = (c) => { setCatEditing(c); setCatForm({ name: c.name, slug: c.slug, desc: c.desc || c.description || '', icon: c.icon || 'Grid' }); setCatOpen(true); };

  const saveCat = async () => {
    if (!catForm.name.trim() || !catForm.slug.trim()) { toast.error('Name and slug are required'); return; }
    setCatSaving(true);
    try {
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken()}` };
      let res;
      if (catEditing) {
        res = await fetch('/api/admin/industries', { method: 'PUT', headers, body: JSON.stringify({ id: catEditing.id, ...catForm }) });
      } else {
        res = await fetch('/api/admin/industries', { method: 'POST', headers, body: JSON.stringify(catForm) });
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error || 'Failed'); return; }
      toast.success(catEditing ? 'Industry updated' : 'Industry created');
      setCatOpen(false); load();
    } finally { setCatSaving(false); }
  };

  const removeCat = async (c) => {
    const usedBy = services.filter(s => s.industrySlug === c.slug && s.active !== false).length;
    const note = usedBy > 0 ? `\n\n⚠ ${usedBy} active service(s) still reference this industry.` : '';
    if (!confirm(`Delete industry "${c.name}"?${note}`)) return;
    const res = await fetch('/api/admin/industries?id=' + c.id, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken()}` },
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) { toast.success('Industry deleted'); load(); }
    else toast.error(data.error || 'Failed');
  };

  const toggleCatActive = async (c) => {
    const res = await putCat({ id: c.id, active: c.active === false });
    if (res.ok) { toast.success(c.active === false ? 'Industry activated' : 'Industry deactivated'); load(); }
    else toast.error('Failed');
  };

  const moveCat = async (c, dir) => {
    const list = [...industries].sort(byOrder);
    const i = list.findIndex(x => x.id === c.id);
    if (i + dir < 0 || i + dir >= list.length) return;
    const reordered = [...list];
    [reordered[i], reordered[i + dir]] = [reordered[i + dir], reordered[i]];
    await Promise.all(reordered.map((x, idx) => ((x.displayOrder ?? -1) === idx ? null : putCat({ id: x.id, displayOrder: idx }))).filter(Boolean));
    load();
  };

  const filtered = services.filter(s => !search || s.name.toLowerCase().includes(search.toLowerCase()) || s.slug.includes(search.toLowerCase()));
  // Group services by industrySlug
  const grouped = {};
  for (const s of filtered) {
    const key = s.industrySlug || '__uncategorized__';
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(s);
  }
  for (const key of Object.keys(grouped)) grouped[key].sort(byOrder);
  const catBySlug = Object.fromEntries(industries.map(c => [c.slug, c]));
  const sortedCats = [...industries].sort(byOrder);

  return (
    <div className="space-y-6" data-testid="admin-services-tab">
      {/* ── INDUSTRIES SECTION ───────────────────────────────────────── */}
      <Card className="p-4 card-soft" data-testid="admin-industries-section">
        <div className="flex flex-wrap items-center gap-3 justify-between mb-3">
          <div>
            <h3 className="font-semibold flex items-center gap-2"><Folder className="h-4 w-4" />Industries</h3>
            <p className="text-xs text-muted-foreground">Top-level groupings · each service belongs to exactly one industry · use arrows to reorder</p>
          </div>
          <Button size="sm" className="btn-primary" onClick={openCatCreate} data-testid="industries-add-btn">
            <FolderPlus className="h-3.5 w-3.5 mr-1.5" />Add industry
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {sortedCats.length === 0 && <span className="text-xs text-muted-foreground">No industries yet.</span>}
          {sortedCats.map((c, idx) => (
            <div
              key={c.id}
              className={`group flex items-center gap-1 pl-3 pr-1 py-1 rounded-full border bg-muted/40 text-xs font-medium ${c.active === false ? 'opacity-50' : ''}`}
              data-testid={`industry-chip-${c.slug}`}
            >
              <span>{c.name}</span>
              {c.active === false && <Badge variant="destructive" className="text-[9px] px-1 py-0">off</Badge>}
              <span className="text-[10px] text-muted-foreground">({services.filter(s => s.industrySlug === c.slug).length})</span>
              <button onClick={() => moveCat(c, -1)} disabled={idx === 0} className="h-5 w-5 rounded-full flex items-center justify-center hover:bg-primary/15 hover:text-primary disabled:opacity-30 transition-colors" title="Move up" data-testid={`industry-up-${c.slug}`}><ArrowUp className="h-2.5 w-2.5" /></button>
              <button onClick={() => moveCat(c, 1)} disabled={idx === sortedCats.length - 1} className="h-5 w-5 rounded-full flex items-center justify-center hover:bg-primary/15 hover:text-primary disabled:opacity-30 transition-colors" title="Move down" data-testid={`industry-down-${c.slug}`}><ArrowDown className="h-2.5 w-2.5" /></button>
              <button onClick={() => toggleCatActive(c)} className="h-5 w-5 rounded-full flex items-center justify-center hover:bg-primary/15 hover:text-primary transition-colors" title={c.active === false ? 'Activate' : 'Deactivate'} data-testid={`industry-toggle-${c.slug}`}>{c.active === false ? <EyeOff className="h-2.5 w-2.5" /> : <Eye className="h-2.5 w-2.5" />}</button>
              <button onClick={() => openCatEdit(c)} className="h-5 w-5 rounded-full flex items-center justify-center hover:bg-primary/15 hover:text-primary transition-colors" title="Edit industry" data-testid={`industry-edit-${c.slug}`}><Pencil className="h-2.5 w-2.5" /></button>
              <button onClick={() => removeCat(c)} className="h-5 w-5 rounded-full flex items-center justify-center hover:bg-destructive/15 hover:text-destructive transition-colors" title="Delete industry" data-testid={`industry-delete-${c.slug}`}><Trash2 className="h-2.5 w-2.5" /></button>
            </div>
          ))}
        </div>
      </Card>

      {/* ── SERVICES SECTION ──────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <Input className="max-w-xs h-8 text-sm" placeholder="Search services…" value={search} onChange={e => setSearch(e.target.value)} data-testid="services-search" />
          <span className="text-xs text-muted-foreground whitespace-nowrap">{filtered.length} services</span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading} data-testid="services-refresh">
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />Refresh
          </Button>
          <Button size="sm" className="btn-primary" onClick={openSvcCreate} data-testid="services-add-btn">
            <Plus className="h-3.5 w-3.5 mr-1.5" />Add service
          </Button>
        </div>
      </div>

      {/* Services grouped by industry */}
      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {Array(6).fill(0).map((_, i) => <Card key={i} className="p-4 h-28 animate-pulse bg-muted/40" />)}
        </div>
      ) : Object.keys(grouped).length === 0 ? (
        <div className="text-center py-12 text-muted-foreground text-sm">No services found</div>
      ) : (
        <div className="space-y-4">
          {Object.entries(grouped).map(([catSlug, list]) => {
            const cat = catBySlug[catSlug];
            const isUncat = catSlug === '__uncategorized__';
            return (
              <div key={catSlug} data-testid={`services-group-${catSlug}`}>
                <div className="flex items-center gap-2 mb-2">
                  <Folder className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="font-semibold text-sm">{isUncat ? 'Uncategorized' : (cat?.name || catSlug)}</span>
                  <Badge variant="outline" className="text-[10px]">{list.length}</Badge>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {list.map((s, i) => (
                    <Card key={s.id} className={`p-4 card-soft ${s.active === false ? 'opacity-50' : ''}`} data-testid={`service-card-${s.slug}`}>
                      <div className="flex items-start justify-between">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="font-semibold text-sm">{s.name}</span>
                            {s.active === false && <Badge variant="destructive" className="text-[10px]">Inactive</Badge>}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                            <Tag className="h-3 w-3" /><code>{s.slug}</code>
                            <DollarSign className="h-3 w-3 ml-1" />{s.creditCost ?? 5} credits
                          </div>
                          {(s.desc || s.description) && <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{s.desc || s.description}</p>}
                        </div>
                        <div className="flex flex-col items-end gap-1 ml-2 shrink-0">
                          <div className="flex gap-0.5">
                            <Button variant="ghost" size="icon" className="h-7 w-7" disabled={i === 0} onClick={() => moveSvc(s, -1)} title="Move up" data-testid={`service-up-${s.slug}`}><ArrowUp className="h-3.5 w-3.5" /></Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7" disabled={i === list.length - 1} onClick={() => moveSvc(s, 1)} title="Move down" data-testid={`service-down-${s.slug}`}><ArrowDown className="h-3.5 w-3.5" /></Button>
                          </div>
                          <div className="flex gap-0.5">
                            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => toggleSvcActive(s)} title={s.active === false ? 'Activate' : 'Deactivate'} data-testid={`service-toggle-${s.slug}`}>{s.active === false ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}</Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openSvcEdit(s)} data-testid={`edit-service-${s.slug}`}><Pencil className="h-3.5 w-3.5" /></Button>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => removeSvc(s)} data-testid={`delete-service-${s.slug}`}><Trash2 className="h-3.5 w-3.5" /></Button>
                          </div>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── SERVICE DIALOG ────────────────────────────────────────────── */}
      <Dialog open={svcOpen} onOpenChange={v => !v && setSvcOpen(false)}>
        <DialogContent data-testid="service-dialog">
          <DialogHeader><DialogTitle>{svcEditing ? 'Edit service' : 'Add service'}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Name *</Label>
                <Input value={svcForm.name} onChange={e => setSvcForm(f => ({ ...f, name: e.target.value, slug: svcEditing ? f.slug : slugify(e.target.value) }))} data-testid="service-name-input" />
              </div>
              <div>
                <Label>Slug *</Label>
                <Input value={svcForm.slug} onChange={e => setSvcForm(f => ({ ...f, slug: e.target.value }))} data-testid="service-slug-input" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Industry *</Label>
                <Select value={svcForm.industrySlug || ''} onValueChange={v => setSvcForm(f => ({ ...f, industrySlug: v }))}>
                  <SelectTrigger data-testid="service-industry-select"><SelectValue placeholder="Select a industry…" /></SelectTrigger>
                  <SelectContent>
                    {sortedCats.map(c => <SelectItem key={c.id} value={c.slug} data-testid={`service-cat-option-${c.slug}`}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Credit cost</Label>
                <Input type="number" min={1} value={svcForm.creditCost} onChange={e => setSvcForm(f => ({ ...f, creditCost: parseInt(e.target.value) || 5 }))} data-testid="service-creditcost-input" />
              </div>
            </div>
            <div>
              <Label>Icon</Label>
              <Select value={svcForm.icon} onValueChange={v => setSvcForm(f => ({ ...f, icon: v }))}>
                <SelectTrigger data-testid="service-icon-select"><SelectValue /></SelectTrigger>
                <SelectContent>{SERVICE_ICON_NAMES.map(i => <SelectItem key={i} value={i}>{i}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>Description</Label><Textarea rows={2} value={svcForm.desc} onChange={e => setSvcForm(f => ({ ...f, desc: e.target.value }))} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSvcOpen(false)}>Cancel</Button>
            <Button className="btn-primary" onClick={saveSvc} disabled={svcSaving} data-testid="service-save-btn">
              {svcSaving ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}{svcEditing ? 'Save changes' : 'Create service'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── INDUSTRY DIALOG ──────────────────────────────────────────── */}
      <Dialog open={catOpen} onOpenChange={v => !v && setCatOpen(false)}>
        <DialogContent data-testid="industry-dialog">
          <DialogHeader><DialogTitle>{catEditing ? 'Edit industry' : 'Add industry'}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Name *</Label>
                <Input value={catForm.name} onChange={e => setCatForm(f => ({ ...f, name: e.target.value, slug: catEditing ? f.slug : slugify(e.target.value) }))} data-testid="industry-name-input" />
              </div>
              <div>
                <Label>Slug *</Label>
                <Input value={catForm.slug} onChange={e => setCatForm(f => ({ ...f, slug: e.target.value }))} data-testid="industry-slug-input" />
              </div>
            </div>
            <div>
              <Label>Icon</Label>
              <Select value={catForm.icon} onValueChange={v => setCatForm(f => ({ ...f, icon: v }))}>
                <SelectTrigger data-testid="industry-icon-select"><SelectValue /></SelectTrigger>
                <SelectContent>{INDUSTRY_ICON_NAMES.map(i => <SelectItem key={i} value={i}>{i}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label>Description</Label><Textarea rows={2} value={catForm.desc} onChange={e => setCatForm(f => ({ ...f, desc: e.target.value }))} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCatOpen(false)}>Cancel</Button>
            <Button className="btn-primary" onClick={saveCat} disabled={catSaving} data-testid="industry-save-btn">
              {catSaving ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}{catEditing ? 'Save changes' : 'Create industry'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
