'use client';
import { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { ArrowLeft, Plus, Edit2, Trash2, StickyNote, Search, Save, X } from 'lucide-react';
import { toast } from 'sonner';

export default function ProNotesPage() {
  const router = useRouter();
  const [proId, setProId] = useState(null);
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);  // null = new, obj = edit
  const [form, setForm] = useState({ title: '', content: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const p = JSON.parse(localStorage.getItem('pl_profile') || 'null');
    const u = JSON.parse(localStorage.getItem('pl_user') || 'null');
    if (!u || u.role !== 'pro' || !p?.id) { router.push('/pro/login'); return; }
    setProId(p.id);
    load(p.id);
  }, []); // eslint-disable-line

  const load = (id) => {
    fetch('/api/pro/notes?proId=' + id)
      .then(r => r.json())
      .then(d => setNotes(Array.isArray(d) ? d : []))
      .finally(() => setLoading(false));
  };

  const openNew = () => { setEditing(null); setForm({ title: '', content: '' }); setOpen(true); };
  const openEdit = (n) => { setEditing(n); setForm({ title: n.title, content: n.content }); setOpen(true); };

  const save = async () => {
    if (!form.title.trim()) { toast.error('Title required'); return; }
    setSaving(true);
    try {
      let res;
      if (editing) {
        res = await fetch('/api/pro/notes/' + editing.id, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        });
      } else {
        res = await fetch('/api/pro/notes', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ proId, ...form }),
        });
      }
      if (!res.ok) { const e = await res.json(); toast.error(e.error || 'Failed'); return; }
      toast.success(editing ? 'Note updated' : 'Note saved');
      setOpen(false);
      load(proId);
    } catch { toast.error('Network error'); }
    finally { setSaving(false); }
  };

  const del = async (id) => {
    if (!confirm('Delete this note?')) return;
    await fetch('/api/pro/notes/' + id, { method: 'DELETE' });
    toast.success('Note deleted');
    setNotes(ns => ns.filter(n => n.id !== id));
  };

  const q = query.toLowerCase();
  const filtered = q ? notes.filter(n => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)) : notes;

  return (
    <div className="min-h-screen">
      <Header />
      <div className="container mx-auto px-4 py-6 max-w-3xl">
        <div className="flex items-center gap-2 mb-5">
          <Button variant="ghost" size="sm" onClick={() => router.push('/pro/dashboard')} data-testid="back-to-dashboard">
            <ArrowLeft className="h-4 w-4 mr-1" />Dashboard
          </Button>
        </div>

        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-2xl font-bold">Notes</h1>
            <p className="text-sm text-muted-foreground">Private notes for your business</p>
          </div>
          <Button onClick={openNew} className="btn-primary" data-testid="new-note-btn">
            <Plus className="h-4 w-4 mr-1" />New note
          </Button>
        </div>

        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search notes…" value={query} onChange={e => setQuery(e.target.value)} data-testid="notes-search" />
        </div>

        {loading && <div className="text-center py-10 text-muted-foreground text-sm">Loading…</div>}
        {!loading && filtered.length === 0 && (
          <Card className="p-12 text-center">
            <StickyNote className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-30" />
            <p className="font-medium">{query ? 'No notes match your search' : 'No notes yet'}</p>
            {!query && <p className="text-sm text-muted-foreground mt-1">Create notes to store reminders, client info, or job details.</p>}
          </Card>
        )}

        <div className="space-y-3" data-testid="notes-list">
          {filtered.map(n => (
            <Card key={n.id} className="p-4 card-soft" data-testid={`note-${n.id}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{n.title}</div>
                  <p className="text-sm text-muted-foreground mt-1 line-clamp-3">{n.content}</p>
                  <div className="text-xs text-muted-foreground mt-2">
                    {n.updatedAt ? new Date(n.updatedAt).toLocaleDateString() : ''}
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => openEdit(n)} data-testid={`note-edit-${n.id}`}>
                    <Edit2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="icon" variant="ghost" className="h-8 w-8 text-red-500 hover:text-red-600" onClick={() => del(n.id)} data-testid={`note-delete-${n.id}`}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </div>

      <Dialog open={open} onOpenChange={v => !v && setOpen(false)}>
        <DialogContent className="max-w-lg" data-testid="note-dialog">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit note' : 'New note'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label>Title</Label>
              <Input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="Note title…" data-testid="note-title-input" />
            </div>
            <div>
              <Label>Content</Label>
              <Textarea rows={8} value={form.content} onChange={e => setForm(f => ({ ...f, content: e.target.value }))} placeholder="Write your note…" data-testid="note-content-input" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}><X className="h-4 w-4 mr-1" />Cancel</Button>
            <Button className="btn-primary" onClick={save} disabled={saving} data-testid="note-save-btn">
              <Save className="h-4 w-4 mr-1" />{saving ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
