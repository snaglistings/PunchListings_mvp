'use client';

import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Trash2, Save, Receipt, Layers } from 'lucide-react';
import { toast } from 'sonner';

const newItem = (desc = '', qty = 1, unitPrice = 0) => ({ _id: Math.random().toString(36).slice(2, 9), desc, qty, unitPrice });

export default function EstimateDialog({ lead, onClose, profile, onCreated, templates = [], onTemplateSaved }) {
  const [items, setItems] = useState([newItem('Service call & diagnostic', 1, 95)]);
  const [markup, setMarkup] = useState(10);
  const [tax, setTax] = useState(8);
  const [notes, setNotes] = useState('');
  const [tplPick, setTplPick] = useState('');
  const [saveTplName, setSaveTplName] = useState('');

  useEffect(() => {
    if (lead) setItems([
      newItem(`${lead.service?.name || lead.serviceSlug || 'Service'} – base scope`, 1, 250),
      newItem('Materials', 1, 120)
    ]);
    setTplPick(''); setSaveTplName('');
  }, [lead?.id]);

  const subtotal = items.reduce((s, li) => s + Number(li.qty || 0) * Number(li.unitPrice || 0), 0);
  const markupAmt = subtotal * (markup / 100);
  const taxAmt = (subtotal + markupAmt) * (tax / 100);
  const total = subtotal + markupAmt + taxAmt;

  const loadTemplate = (id) => {
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    setTplPick(id);
    setItems(t.lineItems && t.lineItems.length ? t.lineItems.map((li) => ({ ...li, _id: li._id || Math.random().toString(36).slice(2, 9) })) : items);
    setMarkup(Number(t.markup || 0));
    setTax(Number(t.tax || 0));
    if (t.notes) setNotes(t.notes);
    toast.success(`Loaded "${t.name}"`);
  };

  const saveAsTemplate = async () => {
    if (!saveTplName.trim()) { toast.error('Template name required'); return; }
    const res = await fetch('/api/estimate-templates', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proId: profile.id, name: saveTplName, lineItems: items, markup, tax, notes })
    });
    if (!res.ok) { toast.error('Failed to save template'); return; }
    toast.success('Template saved');
    setSaveTplName('');
    onTemplateSaved && onTemplateSaved();
  };

  const save = async () => {
    const res = await fetch('/api/quotes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId: lead.id, proId: profile.id, clientName: lead.name, lineItems: items, markup, tax, notes }) });
    const data = await res.json();
    if (!res.ok) { toast.error(data.error || 'failed'); return; }
    toast.success('Estimate created!');
    onCreated();
    onClose();
  };

  return (
    <Dialog open={!!lead} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New estimate</DialogTitle>
          <DialogDescription>For {lead?.name} &middot; {lead?.service?.name || lead?.serviceSlug}</DialogDescription>
        </DialogHeader>

        {templates.length > 0 && (
          <div className="flex items-center gap-2 p-2 border rounded-lg bg-muted/30">
            <Layers className="h-4 w-4 text-muted-foreground" />
            <Select value={tplPick} onValueChange={loadTemplate}>
              <SelectTrigger className="flex-1" data-testid="estimate-template-select"><SelectValue placeholder="Load from template..." /></SelectTrigger>
              <SelectContent>
                {templates.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="space-y-3">
          {items.map((it) => (
            <div key={it._id} className="grid grid-cols-12 gap-2 items-center">
              <Input className="col-span-7" value={it.desc} onChange={e => setItems(items.map((x) => x._id === it._id ? { ...x, desc: e.target.value } : x))} placeholder="Description" />
              <Input className="col-span-2" type="number" value={it.qty} onChange={e => setItems(items.map((x) => x._id === it._id ? { ...x, qty: parseFloat(e.target.value) || 0 } : x))} placeholder="Qty" />
              <Input className="col-span-2" type="number" value={it.unitPrice} onChange={e => setItems(items.map((x) => x._id === it._id ? { ...x, unitPrice: parseFloat(e.target.value) || 0 } : x))} placeholder="Price" />
              <Button variant="ghost" size="icon" className="col-span-1" onClick={() => setItems(items.filter((x) => x._id !== it._id))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => setItems([...items, newItem()])}>
            <Plus className="h-4 w-4 mr-1" />Add line item
          </Button>
          <div className="grid grid-cols-3 gap-3 pt-3 border-t">
            <div><Label>Markup %</Label><Input type="number" value={markup} onChange={e => setMarkup(parseFloat(e.target.value) || 0)} /></div>
            <div><Label>Tax %</Label><Input type="number" value={tax} onChange={e => setTax(parseFloat(e.target.value) || 0)} /></div>
            <div className="flex flex-col items-end justify-end">
              <div className="text-xs text-muted-foreground">Sub ${subtotal.toFixed(2)} +Markup ${markupAmt.toFixed(2)} +Tax ${taxAmt.toFixed(2)}</div>
              <div className="text-2xl font-bold">${total.toFixed(2)}</div>
            </div>
          </div>
          <Textarea placeholder="Notes / scope of work..." value={notes} onChange={e => setNotes(e.target.value)} />

          <div className="flex items-center gap-2 pt-2 border-t">
            <Input className="flex-1" placeholder="Save current as template (e.g. AC Tune-up)" value={saveTplName} onChange={(e) => setSaveTplName(e.target.value)} data-testid="save-template-name" />
            <Button variant="outline" onClick={saveAsTemplate} data-testid="save-template-btn"><Save className="h-4 w-4 mr-1" />Save as template</Button>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={save} className="btn-primary" data-testid="estimate-save-btn"><Receipt className="h-4 w-4 mr-2" />Save estimate</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
