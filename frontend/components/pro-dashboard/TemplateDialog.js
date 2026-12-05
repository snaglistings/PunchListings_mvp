'use client';

import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Plus, Trash2, Save } from 'lucide-react';
import { toast } from 'sonner';

const newItem = () => ({ _id: Math.random().toString(36).slice(2, 9), desc: '', qty: 1, unitPrice: 0 });

export default function TemplateDialog({ open, onClose, editing, profile, onSaved }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [items, setItems] = useState([newItem()]);
  const [markup, setMarkup] = useState(10);
  const [tax, setTax] = useState(8);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (open) {
      if (editing) {
        setName(editing.name || ''); setDescription(editing.description || '');
        setItems(editing.lineItems && editing.lineItems.length ? editing.lineItems.map((x) => ({ ...x, _id: x._id || Math.random().toString(36).slice(2, 9) })) : [newItem()]);
        setMarkup(Number(editing.markup || 0)); setTax(Number(editing.tax || 0)); setNotes(editing.notes || '');
      } else {
        setName(''); setDescription(''); setItems([newItem()]); setMarkup(10); setTax(8); setNotes('');
      }
    }
  }, [open, editing?.id]);

  const save = async () => {
    if (!name.trim()) { toast.error('Name required'); return; }
    if (!profile?.id) return;
    const payload = { proId: profile.id, name, description, lineItems: items, markup: Number(markup), tax: Number(tax), notes };
    const url = editing ? '/api/estimate-templates/' + editing.id : '/api/estimate-templates';
    const method = editing ? 'PATCH' : 'POST';
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!res.ok) { toast.error('Failed to save'); return; }
    toast.success(editing ? 'Template updated' : 'Template created');
    onSaved && onSaved();
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit template' : 'New estimate template'}</DialogTitle>
          <DialogDescription>Create a reusable bundle of line items. Load it into any estimate or batch invoice.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Name</Label>
            <Input data-testid="tpl-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. AC Tune-Up" />
          </div>
          <div>
            <Label>Short description</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional internal description" />
          </div>
          {items.map((it) => (
            <div key={it._id} className="grid grid-cols-12 gap-2 items-center">
              <Input className="col-span-7" value={it.desc} onChange={(e) => setItems(items.map((x) => x._id === it._id ? { ...x, desc: e.target.value } : x))} placeholder="Description" />
              <Input className="col-span-2" type="number" value={it.qty} onChange={(e) => setItems(items.map((x) => x._id === it._id ? { ...x, qty: parseFloat(e.target.value) || 0 } : x))} />
              <Input className="col-span-2" type="number" value={it.unitPrice} onChange={(e) => setItems(items.map((x) => x._id === it._id ? { ...x, unitPrice: parseFloat(e.target.value) || 0 } : x))} />
              <Button variant="ghost" size="icon" className="col-span-1" onClick={() => setItems(items.filter((x) => x._id !== it._id))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => setItems([...items, newItem()])}><Plus className="h-4 w-4 mr-1" />Add line</Button>
          <div className="grid grid-cols-2 gap-3 pt-3 border-t">
            <div><Label>Markup %</Label><Input type="number" value={markup} onChange={(e) => setMarkup(parseFloat(e.target.value) || 0)} /></div>
            <div><Label>Tax %</Label><Input type="number" value={tax} onChange={(e) => setTax(parseFloat(e.target.value) || 0)} /></div>
          </div>
          <Textarea placeholder="Default notes / scope of work..." value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button className="btn-primary" onClick={save} data-testid="tpl-save"><Save className="h-4 w-4 mr-1" />{editing ? 'Save changes' : 'Create template'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
