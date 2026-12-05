'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { ArrowLeft, Plus, Edit2, Trash2, FolderOpen, Image, MapPin, DollarSign, Calendar, X, Save, Eye } from 'lucide-react';
import { toast } from 'sonner';
import ShareButtons from '@/components/ShareButtons';

const emptyForm = () => ({
  title: '', description: '', budget: '', actualPrice: '', date: '',
  address: { street: '', city: '', state: '', zip: '' },
  images: [],
});

export default function ProProjectsPage() {
  const router = useRouter();
  const [proId, setProId] = useState(null);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm());
  const [imgUrl, setImgUrl] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const p = JSON.parse(localStorage.getItem('pl_profile') || 'null');
    const u = JSON.parse(localStorage.getItem('pl_user') || 'null');
    if (!u || u.role !== 'pro' || !p?.id) { router.push('/pro/login'); return; }
    setProId(p.id);
    load(p.id);
  }, []); // eslint-disable-line

  const load = (id) => {
    fetch('/api/pro/projects?proId=' + id)
      .then(r => r.json())
      .then(d => setProjects(Array.isArray(d) ? d : []))
      .finally(() => setLoading(false));
  };

  const openNew = () => { setEditing(null); setForm(emptyForm()); setImgUrl(''); setOpen(true); };
  const openEdit = (p) => {
    setEditing(p);
    setForm({
      title: p.title || '', description: p.description || '',
      budget: p.budget || '', actualPrice: p.actualPrice || '',
      date: p.date ? new Date(p.date).toISOString().split('T')[0] : '',
      address: p.address || { street: '', city: '', state: '', zip: '' },
      images: p.images || [],
    });
    setImgUrl('');
    setOpen(true);
  };

  const addImg = () => {
    const url = imgUrl.trim();
    if (!url) return;
    if (form.images.length >= 8) { toast.error('Max 8 images per project'); return; }
    setForm(f => ({ ...f, images: [...f.images, { url, before: false, after: false, title: '', description: '' }] }));
    setImgUrl('');
  };
  const removeImg = (i) => setForm(f => ({ ...f, images: f.images.filter((_, idx) => idx !== i) }));
  const toggleImgFlag = (i, flag) => setForm(f => ({
    ...f,
    images: f.images.map((img, idx) => idx === i ? { ...img, [flag]: !img[flag] } : img),
  }));

  const save = async () => {
    if (!form.title.trim()) { toast.error('Title required'); return; }
    setSaving(true);
    try {
      const url = editing ? `/api/pro/projects/${editing.id}` : '/api/pro/projects';
      const method = editing ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proId, ...form }),
      });
      if (!res.ok) { const e = await res.json(); toast.error(e.error || 'Failed'); return; }
      toast.success(editing ? 'Project updated' : 'Project created');
      setOpen(false);
      load(proId);
    } catch { toast.error('Network error'); }
    finally { setSaving(false); }
  };

  const del = async (id) => {
    if (!confirm('Delete this project?')) return;
    await fetch('/api/pro/projects/' + id, { method: 'DELETE' });
    toast.success('Project deleted');
    setProjects(ps => ps.filter(p => p.id !== id));
  };

  return (
    <div className="min-h-screen">
      <Header />
      <div className="container mx-auto px-4 py-6 max-w-4xl">
        <div className="flex items-center gap-2 mb-5">
          <Button variant="ghost" size="sm" onClick={() => router.push('/pro/dashboard')} data-testid="back-btn">
            <ArrowLeft className="h-4 w-4 mr-1" />Dashboard
          </Button>
        </div>

        <div className="flex items-center justify-between mb-5">
          <div>
            <h1 className="text-2xl font-bold">Projects</h1>
            <p className="text-sm text-muted-foreground">Showcase completed work with photos and project details</p>
          </div>
          <Button onClick={openNew} className="btn-primary" data-testid="new-project-btn">
            <Plus className="h-4 w-4 mr-1" />New project
          </Button>
        </div>

        {loading && <div className="text-center py-12 text-muted-foreground">Loading…</div>}
        {!loading && projects.length === 0 && (
          <Card className="p-12 text-center">
            <FolderOpen className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-30" />
            <p className="font-medium">No projects yet</p>
            <p className="text-sm text-muted-foreground mt-1">Add completed projects to show clients your quality of work.</p>
          </Card>
        )}

        <div className="grid md:grid-cols-2 gap-4" data-testid="projects-list">
          {projects.map(proj => (
            <Card key={proj.id} className="card-soft overflow-hidden" data-testid={`project-${proj.id}`}>
              {proj.images?.length > 0 && (
                <div className="grid grid-cols-3 gap-0.5 h-36">
                  {proj.images.slice(0, 3).map((img, i) => (
                    <div key={i} className="relative overflow-hidden">
                      <img src={img.url} alt={img.title || 'project'} className="w-full h-full object-cover" />
                      {img.before && <Badge className="absolute bottom-1 left-1 text-[9px] bg-amber-500">Before</Badge>}
                      {img.after && <Badge className="absolute bottom-1 left-1 text-[9px] bg-green-500">After</Badge>}
                    </div>
                  ))}
                </div>
              )}
              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{proj.title}</div>
                    {proj.description && <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{proj.description}</p>}
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => window.open(`/project/${proj.id}`, '_blank')} title="Preview public page" data-testid={`proj-preview-${proj.id}`}>
                      <Eye className="h-3.5 w-3.5" />
                    </Button>
                    <ShareButtons
                      url={(typeof window !== 'undefined' ? window.location.origin : '') + `/project/${proj.id}`}
                      text={`${proj.title}${proj.address?.city ? ` — ${proj.address.city}, ${proj.address.state || ''}` : ''}`}
                      imageUrl={proj.images?.[0]?.url || ''}
                      testidPrefix={`proj-share-${proj.id}`}
                    />
                    <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => openEdit(proj)} data-testid={`proj-edit-${proj.id}`}>
                      <Edit2 className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-red-500 hover:text-red-600" onClick={() => del(proj.id)} data-testid={`proj-delete-${proj.id}`}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-3 mt-2 text-xs text-muted-foreground">
                  {proj.budget && <span className="flex items-center gap-1"><DollarSign className="h-3 w-3" />Est: {proj.budget}</span>}
                  {proj.actualPrice && <span className="flex items-center gap-1"><DollarSign className="h-3 w-3 text-green-500" />Actual: {proj.actualPrice}</span>}
                  {proj.date && <span className="flex items-center gap-1"><Calendar className="h-3 w-3" />{new Date(proj.date).toLocaleDateString()}</span>}
                </div>
                {(proj.address?.city || proj.address?.state) && (
                  <div className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                    <MapPin className="h-3 w-3" />
                    {[proj.address.street, proj.address.city, proj.address.state, proj.address.zip].filter(Boolean).join(', ')}
                  </div>
                )}
                <div className="text-xs text-muted-foreground mt-1">
                  {proj.images?.length || 0} photo{(proj.images?.length || 0) !== 1 ? 's' : ''}
                </div>
              </div>
            </Card>
          ))}
        </div>
      </div>

      <Dialog open={open} onOpenChange={v => !v && setOpen(false)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="project-dialog">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit project' : 'New project'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <Label>Project title *</Label>
                <Input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="e.g. Kitchen renovation – Atlanta" data-testid="proj-title-input" />
              </div>
              <div className="sm:col-span-2">
                <Label>Description</Label>
                <Textarea rows={3} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="Describe the scope of work…" />
              </div>
              <div>
                <Label>Budget estimate</Label>
                <Input value={form.budget} onChange={e => setForm(f => ({ ...f, budget: e.target.value }))} placeholder="$2,500" />
              </div>
              <div>
                <Label>Actual cost</Label>
                <Input value={form.actualPrice} onChange={e => setForm(f => ({ ...f, actualPrice: e.target.value }))} placeholder="$2,200" />
              </div>
              <div>
                <Label>Date completed</Label>
                <Input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
              </div>
              <div>
                <Label>City, State</Label>
                <Input
                  value={`${form.address.city}${form.address.city && form.address.state ? ', ' : ''}${form.address.state}`}
                  onChange={e => {
                    const parts = e.target.value.split(',');
                    setForm(f => ({ ...f, address: { ...f.address, city: (parts[0] || '').trim(), state: (parts[1] || '').trim() } }));
                  }}
                  placeholder="Atlanta, GA"
                />
              </div>
              <div>
                <Label>Street</Label>
                <Input value={form.address.street} onChange={e => setForm(f => ({ ...f, address: { ...f.address, street: e.target.value } }))} placeholder="123 Main St" />
              </div>
              <div>
                <Label>ZIP</Label>
                <Input value={form.address.zip} onChange={e => setForm(f => ({ ...f, address: { ...f.address, zip: e.target.value } }))} placeholder="30308" />
              </div>
            </div>

            <div>
              <Label>Photos ({form.images.length}/8)</Label>
              <div className="flex gap-2 mt-1">
                <Input value={imgUrl} onChange={e => setImgUrl(e.target.value)} placeholder="Paste image URL…" data-testid="proj-img-url-input" />
                <Button type="button" size="sm" variant="outline" onClick={addImg} disabled={form.images.length >= 8} data-testid="proj-add-img-btn">
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {form.images.length > 0 && (
                <div className="grid grid-cols-4 gap-2 mt-2">
                  {form.images.map((img, i) => (
                    <div key={i} className="relative group rounded-lg overflow-hidden border">
                      <img src={img.url} alt="" className="w-full h-20 object-cover" />
                      <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1">
                        <button type="button" onClick={() => toggleImgFlag(i, 'before')} className={`text-[10px] px-1 rounded ${img.before ? 'bg-amber-400 text-black' : 'bg-white/20 text-white'}`}>Before</button>
                        <button type="button" onClick={() => toggleImgFlag(i, 'after')} className={`text-[10px] px-1 rounded ${img.after ? 'bg-green-400 text-black' : 'bg-white/20 text-white'}`}>After</button>
                        <button type="button" onClick={() => removeImg(i)} className="text-red-400"><X className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}><X className="h-4 w-4 mr-1" />Cancel</Button>
            <Button className="btn-primary" onClick={save} disabled={saving} data-testid="proj-save-btn">
              <Save className="h-4 w-4 mr-1" />{saving ? 'Saving…' : 'Save project'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
