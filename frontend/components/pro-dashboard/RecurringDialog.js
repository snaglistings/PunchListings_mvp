'use client';

import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Trash2, Save, Layers } from 'lucide-react';
import { toast } from 'sonner';

const newItem = () => ({ _id: Math.random().toString(36).slice(2, 9), desc: '', qty: 1, unitPrice: 0 });

export default function RecurringDialog({ open, onClose, editing, profile, templates = [], onSaved }) {
  const today = new Date().toISOString().split('T')[0];
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [items, setItems] = useState([newItem()]);
  const [markup, setMarkup] = useState(10);
  const [tax, setTax] = useState(8);
  const [notes, setNotes] = useState('');
  const [frequency, setFrequency] = useState('monthly');
  const [startDate, setStartDate] = useState(today);
  const [tplPick, setTplPick] = useState('');

  useEffect(() => {
    if (open) {
      if (editing) {
        setClientName(editing.clientName || '');
        setClientEmail(editing.clientEmail || '');
        setItems(editing.lineItems && editing.lineItems.length ? editing.lineItems.map((x) => ({ ...x, _id: x._id || Math.random().toString(36).slice(2, 9) })) : [newItem()]);
        setMarkup(Number(editing.markup || 0)); setTax(Number(editing.tax || 0)); setNotes(editing.notes || '');
        setFrequency(editing.frequency || 'monthly');
        setStartDate((editing.nextDueDate || editing.startDate || new Date().toISOString()).split('T')[0]);
      } else {
        setClientName(''); setClientEmail(''); setItems([newItem()]);
        setMarkup(10); setTax(8); setNotes(''); setFrequency('monthly'); setStartDate(today); setTplPick('');
      }
    }
  }, [open, editing?.id]);

  const loadTemplate = (id) => {
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    setTplPick(id);
    setItems(t.lineItems && t.lineItems.length ? t.lineItems.map((li) => ({ ...li, _id: li._id || Math.random().toString(36).slice(2, 9) })) : items);
    setMarkup(Number(t.markup || 0)); setTax(Number(t.tax || 0));
    if (t.notes) setNotes(t.notes);
  };

  const save = async () => {
    if (!clientName.trim()) { toast.error('Client name required'); return; }
    if (!items.some((i) => i.desc)) { toast.error('Add at least one line item'); return; }
    const payload = { clientName, clientEmail, lineItems: items, markup: Number(markup), tax: Number(tax), notes, frequency };
    if (editing) {
      const res = await fetch('/api/recurring-invoices/' + editing.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { toast.error('Update failed'); return; }
      toast.success('Schedule updated');
    } else {
      const res = await fetch('/api/recurring-invoices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proId: profile.id, ...payload, startDate }) });
      if (!res.ok) { toast.error('Create failed'); return; }
      toast.success('Recurring schedule created');
    }
    onSaved && onSaved();
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit recurring schedule' : 'New recurring schedule'}</DialogTitle>
          <DialogDescription>Auto-generates an invoice every cycle. You can pause anytime.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Client name</Label><Input data-testid="rec-client-name" value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Acme Property Mgmt" /></div>
            <div><Label>Client email</Label><Input value={clientEmail} onChange={(e) => setClientEmail(e.target.value)} placeholder="ap@acme.com" /></div>
          </div>
          {!editing && templates.length > 0 && (
            <div className="flex items-center gap-2 p-2 border rounded-lg bg-muted/30">
              <Layers className="h-4 w-4 text-muted-foreground" />
              <Select value={tplPick} onValueChange={loadTemplate}>
                <SelectTrigger className="flex-1"><SelectValue placeholder="Load from template..." /></SelectTrigger>
                <SelectContent>{templates.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          {items.map((it, i) => (
            <div key={it._id} className="grid grid-cols-12 gap-2 items-center">
              <Input className="col-span-7" value={it.desc} onChange={(e) => setItems(items.map((x, j) => j === i ? { ...x, desc: e.target.value } : x))} placeholder="Description" />
              <Input className="col-span-2" type="number" value={it.qty} onChange={(e) => setItems(items.map((x, j) => j === i ? { ...x, qty: parseFloat(e.target.value) || 0 } : x))} />
              <Input className="col-span-2" type="number" value={it.unitPrice} onChange={(e) => setItems(items.map((x, j) => j === i ? { ...x, unitPrice: parseFloat(e.target.value) || 0 } : x))} />
              <Button variant="ghost" size="icon" className="col-span-1" onClick={() => setItems(items.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => setItems([...items, newItem()])}><Plus className="h-4 w-4 mr-1" />Add line</Button>
          <div className="grid grid-cols-3 gap-3 pt-3 border-t">
            <div>
              <Label>Frequency</Label>
              <Select value={frequency} onValueChange={setFrequency}>
                <SelectTrigger data-testid="rec-frequency"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="weekly">Weekly</SelectItem>
                  <SelectItem value="biweekly">Biweekly</SelectItem>
                  <SelectItem value="monthly">Monthly</SelectItem>
                  <SelectItem value="quarterly">Quarterly</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div><Label>Markup %</Label><Input type="number" value={markup} onChange={(e) => setMarkup(parseFloat(e.target.value) || 0)} /></div>
            <div><Label>Tax %</Label><Input type="number" value={tax} onChange={(e) => setTax(parseFloat(e.target.value) || 0)} /></div>
          </div>
          {!editing && (
            <div><Label>First invoice date</Label><Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
          )}
          <Textarea placeholder="Notes (e.g. PO #, scope details)" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button className="btn-primary" onClick={save} data-testid="rec-save"><Save className="h-4 w-4 mr-1" />{editing ? 'Save changes' : 'Create schedule'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
