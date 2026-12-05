'use client';

/**
 * Shared edit dialog for quotes & invoices.
 *
 * Props:
 *   open, onClose, doc (the quote or invoice), kind ('quote' | 'invoice'),
 *   onSaved (newDoc) — called after PATCH succeeds.
 *
 * Recomputes totals live; server re-derives on PATCH for safety.
 */

import { useEffect, useState, useMemo } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Trash2, Save, Loader2, LayoutTemplate } from 'lucide-react';
import { toast } from 'sonner';

const round2 = (n) => Math.round(n * 100) / 100;

function newItem(desc = '', qty = 1, unitPrice = 0) {
  return { _id: Math.random().toString(36).slice(2, 9), desc, qty, unitPrice };
}

function normaliseItems(arr) {
  return (arr || []).map(li => ({
    _id: li._id || Math.random().toString(36).slice(2, 9),
    desc: li.desc ?? li.description ?? '',
    qty: Number(li.qty ?? 1),
    unitPrice: Number(li.unitPrice ?? li.price ?? 0),
  }));
}

export default function DocEditDialog({ open, onClose, doc, kind = 'quote', onSaved, createMode = false, proId }) {
  const [items, setItems] = useState([]);
  const [markup, setMarkup] = useState(0);
  const [tax, setTax]       = useState(0);
  const [notes, setNotes]   = useState('');
  const [clientName, setClientName] = useState('');
  const [recipientEmail,setRecipientEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [selectedTplId, setSelectedTplId] = useState('');

  // Fetch templates only in create mode (no need when editing existing doc)
  useEffect(() => {
    if (!open || !createMode || !proId) { setTemplates([]); setSelectedTplId(''); return; }
    const tplKind = kind === 'invoice' ? 'invoice' : 'estimate';
    fetch(`/api/pro/templates?proId=${proId}&kind=${tplKind}`)
      .then(r => r.ok ? r.json() : [])
      .then(d => setTemplates(Array.isArray(d) ? d : []))
      .catch(() => setTemplates([]));
  }, [open, createMode, proId, kind]);

  useEffect(() => {
    if (open) {
      if (createMode) {
        setItems([newItem()]); setMarkup(0); setTax(8); setNotes(''); setClientName(''); setRecipientEmail(''); setSelectedTplId('');
      } else if (doc) {
        setItems(normaliseItems(doc.lineItems));
        setMarkup(Number(doc.markup || 0));
        setTax(Number(doc.tax || 0));
        setNotes(doc.notes || '');
        setClientName(doc.clientName || '');
      }
    }
  }, [open, doc, createMode]);

  const applyTemplate = (tplId) => {
    setSelectedTplId(tplId);
    if (!tplId) return;
    const tpl = templates.find(t => t.id === tplId);
    if (!tpl) return;
    setItems(normaliseItems(tpl.lineItems?.length ? tpl.lineItems : [{ desc: '', qty: 1, unitPrice: 0 }]));
    setMarkup(Number(tpl.markup || 0));
    setTax(Number(tpl.tax || 0));
    const noteParts = [tpl.notes, tpl.terms].filter(Boolean).join('\n\n');
    setNotes(noteParts);
    toast.success(`Applied template "${tpl.name}"`);
  };

  const totals = useMemo(() => {
    const subtotal = items.reduce((s, li) => s + Number(li.qty || 0) * Number(li.unitPrice || 0), 0);
    const markupAmt = subtotal * (markup / 100);
    const taxBase = subtotal + markupAmt;
    const taxAmt = taxBase * (tax / 100);
    const total = taxBase + taxAmt;
    return {
      subtotal: round2(subtotal),
      markupAmt: round2(markupAmt),
      taxAmt: round2(taxAmt),
      total: round2(total),
    };
  }, [items, markup, tax]);

  const updateItem = (id, key, value) => {
    setItems(items.map(it => it._id === id ? { ...it, [key]: key === 'desc' ? value : (parseFloat(value) || 0) } : it));
  };
  const removeItem = (id) => setItems(items.filter(it => it._id !== id));
  const addItem    = () => setItems([...items, newItem()]);

  const save = async () => {
    if (items.length === 0) { toast.error('Add at least one line item'); return; }
    setSaving(true);
    try {
      const isInvoice = kind === 'invoice';
      const url = createMode
        ? '/api/' + (isInvoice ? 'invoices' : 'quotes')
        : '/api/' + (isInvoice ? 'invoices' : 'quotes') + '/' + doc?.id;
      const method = createMode ? 'POST' : 'PATCH';
      const body = {
        lineItems: items.map(({ _id, desc, qty, unitPrice }) => ({ _id, desc, qty, unitPrice })),
        markup, tax, notes, clientName,
        ...(createMode && proId ? { proId, recipientEmail:recipientEmail.trim() } : {}),
      };
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error || 'Failed to save'); return; }
      toast.success(`${isInvoice ? 'Invoice' : 'Estimate'} ${createMode ? 'created' : 'updated'}`);
      onSaved?.(data[kind] || data.quote || data.invoice);
      onClose?.();
    } catch (e) {
      toast.error('Network error');
    } finally {
      setSaving(false);
    }
  };

  if (!createMode && !doc) return null;
  const title = createMode
    ? (kind === 'invoice' ? 'New invoice' : 'New estimate')
    : (kind === 'invoice' ? 'Edit invoice' : 'Edit estimate');

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose?.()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="doc-edit-dialog">
        <DialogHeader>
          <DialogTitle data-testid="doc-edit-title">{title}{!createMode && doc?.id ? ` #${doc.id.slice(0, 8).toUpperCase()}` : ''}</DialogTitle>
          <DialogDescription>
            {createMode ? 'Add line items, markup and tax. Totals calculate automatically.' : 'Update line items, markup, tax, and notes. Totals re-calculate automatically.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {createMode && templates.length > 0 && (
            <div data-testid="doc-edit-template-picker">
              <Label className="flex items-center gap-1.5"><LayoutTemplate className="h-3.5 w-3.5" /> Start from template</Label>
              <Select value={selectedTplId || undefined} onValueChange={applyTemplate}>
                <SelectTrigger data-testid="doc-edit-template-select">
                  <SelectValue placeholder={`Choose a saved ${kind === 'invoice' ? 'invoice' : 'estimate'} template…`} />
                </SelectTrigger>
                <SelectContent>
                  {templates.map(t => (
                    <SelectItem key={t.id} value={t.id} data-testid={`doc-edit-template-opt-${t.id}`}>
                      {t.name} {t.kind === 'both' ? '· both' : `· ${t.kind}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground mt-1">
                Picking a template pre-fills line items, markup, tax, notes & terms. You can still edit after.
              </p>
            </div>
          )}

          {createMode && <div><Label>Registered homeowner email (optional for offline clients)</Label><Input type="email" value={recipientEmail} onChange={e=>setRecipientEmail(e.target.value)} placeholder="Homeowner account email" /></div>}
          <div>
            <Label>Client name</Label>
            <Input
              value={clientName}
              onChange={e => setClientName(e.target.value)}
              data-testid="doc-edit-client"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <Label>Line items</Label>
              <Button size="sm" variant="outline" onClick={addItem} data-testid="doc-edit-add-item">
                <Plus className="h-3.5 w-3.5 mr-1.5" /> Add item
              </Button>
            </div>
            <div className="space-y-2" data-testid="doc-edit-items">
              {items.length === 0 && (
                <p className="text-xs text-muted-foreground py-3 text-center border border-dashed rounded-lg">
                  No items yet — click "Add item".
                </p>
              )}
              {items.map((it, idx) => (
                <div key={it._id} className="grid grid-cols-12 gap-2 items-center" data-testid={`doc-edit-item-${idx}`}>
                  <Input
                    className="col-span-6"
                    value={it.desc}
                    onChange={e => updateItem(it._id, 'desc', e.target.value)}
                    placeholder="Description"
                    data-testid={`doc-edit-item-desc-${idx}`}
                  />
                  <Input
                    className="col-span-2"
                    type="number"
                    min="0"
                    step="0.01"
                    value={it.qty}
                    onChange={e => updateItem(it._id, 'qty', e.target.value)}
                    placeholder="Qty"
                    data-testid={`doc-edit-item-qty-${idx}`}
                  />
                  <Input
                    className="col-span-3"
                    type="number"
                    min="0"
                    step="0.01"
                    value={it.unitPrice}
                    onChange={e => updateItem(it._id, 'unitPrice', e.target.value)}
                    placeholder="Unit $"
                    data-testid={`doc-edit-item-price-${idx}`}
                  />
                  <button
                    onClick={() => removeItem(it._id)}
                    className="col-span-1 text-muted-foreground hover:text-red-500 inline-flex items-center justify-center"
                    title="Remove item"
                    data-testid={`doc-edit-item-remove-${idx}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Markup %</Label>
              <Input
                type="number"
                min="0"
                step="0.1"
                value={markup}
                onChange={e => setMarkup(parseFloat(e.target.value) || 0)}
                data-testid="doc-edit-markup"
              />
            </div>
            <div>
              <Label>Tax %</Label>
              <Input
                type="number"
                min="0"
                step="0.1"
                value={tax}
                onChange={e => setTax(parseFloat(e.target.value) || 0)}
                data-testid="doc-edit-tax"
              />
            </div>
          </div>

          <div className="rounded-lg border bg-muted/20 p-3 text-sm" data-testid="doc-edit-summary">
            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="font-mono">${totals.subtotal.toFixed(2)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Markup ({markup}%)</span><span className="font-mono">${totals.markupAmt.toFixed(2)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Tax ({tax}%)</span><span className="font-mono">${totals.taxAmt.toFixed(2)}</span></div>
            <div className="flex justify-between mt-2 pt-2 border-t font-bold text-base">
              <span>Total</span>
              <span className="font-mono" data-testid="doc-edit-total">${totals.total.toFixed(2)}</span>
            </div>
          </div>

          <div>
            <Label>Notes</Label>
            <Textarea
              rows={3}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Internal or customer-facing notes…"
              data-testid="doc-edit-notes"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving} data-testid="doc-edit-cancel">Cancel</Button>
          <Button className="btn-primary" onClick={save} disabled={saving} data-testid="doc-edit-save">
            {saving ? <><Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> Saving…</> : <><Save className="h-4 w-4 mr-1.5" /> Save changes</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
