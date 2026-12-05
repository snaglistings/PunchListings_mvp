'use client';

import { useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Receipt, Download, CheckCircle2, Repeat, Layers, FileStack, Eye, Pencil, Trash2, RotateCcw, History as HistoryIcon, Send } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { downloadDocPdf } from '@/lib/pdf';
import PreviewDialog from '@/components/PreviewDialog';
import DocEditDialog from '@/components/pro-dashboard/DocEditDialog';
import HistoryList from '@/components/pro-dashboard/HistoryList';
import SendDocDialog from '@/components/pro-dashboard/SendDocDialog';
import TemplateManagerSection from '@/components/pro-dashboard/TemplateManagerSection';

function toPreviewItems(lineItems = []) {
  return lineItems.map(li => ({
    description: li.desc || li.description || 'Item',
    qty: li.qty,
    price: Number(li.qty || 0) * Number(li.unitPrice || li.price || 0),
  }));
}

export default function InvoicesTab({ invoices, templates, profile, onBatchOpen, onRefresh }) {
  const [preview, setPreview] = useState(null);
  const [edit, setEdit] = useState(null);
  const [creating, setCreating] = useState(false);
  const [unpayInv, setUnpayInv] = useState(null);
  const [unpayReason, setUnpayReason] = useState('');
  const [historyOpen, setHistoryOpen] = useState({});
  const [sending, setSending] = useState(null); // invoice being sent

  const markPaid = async (id) => {
    const res = await fetch('/api/invoices/' + id + '/pay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actorRole: 'pro', actorId: profile?.id }),
    });
    if (!res.ok) { toast.error('Failed to mark paid'); return; }
    toast.success('Marked as paid!');
    onRefresh();
  };

  const acceptInvoice = async (inv) => {
    if (!window.confirm(`Mark invoice #${inv.id.slice(0,8).toUpperCase()} as accepted by ${inv.clientName || 'the client'}?`)) return;
    const res = await fetch('/api/invoices/' + inv.id + '/accept', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actorRole: 'pro', actorId: profile?.id, actorName: inv.clientName }),
    });
    if (!res.ok) { toast.error('Failed to accept'); return; }
    toast.success('Invoice marked as accepted');
    onRefresh();
  };

  const submitUnpay = async () => {
    if (!unpayInv) return;
    const reason = unpayReason.trim();
    if (!reason) { toast.error('Please enter a reason'); return; }
    const res = await fetch('/api/invoices/' + unpayInv.id + '/unpay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason, actorRole: 'pro', actorId: profile?.id }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(data.error || 'Failed to un-mark paid'); return; }
    toast.success('Invoice reverted to unpaid');
    setUnpayInv(null);
    setUnpayReason('');
    onRefresh();
  };

  const deleteInvoice = async (inv) => {
    if (!window.confirm(`Delete invoice #${inv.id.slice(0, 8).toUpperCase()}? This cannot be undone.`)) return;
    const res = await fetch('/api/invoices/' + inv.id, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(data.error || 'Failed to delete'); return; }
    toast.success('Invoice deleted');
    onRefresh?.();
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between mb-1">
        <h3 className="text-sm text-muted-foreground">{invoices.length} invoice{invoices.length === 1 ? '' : 's'}</h3>
        <div className="flex gap-2">
          <Button size="sm" className="btn-primary" onClick={() => setCreating(true)} data-testid="new-invoice-btn">
            <Receipt className="h-4 w-4 mr-1" /> New invoice
          </Button>
          <Button size="sm" variant="outline" onClick={onBatchOpen} data-testid="invoice-batch-btn" disabled={templates.length === 0}>
            <FileStack className="h-4 w-4 mr-1" /> Batch invoice
          </Button>
        </div>
      </div>
      {invoices.length === 0 ? (
        <Card className="p-12 text-center">
          <Receipt className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
          <p className="font-medium">No invoices yet</p>
          <p className="text-sm text-muted-foreground mt-1">Convert an estimate, set up a recurring schedule, or use Batch invoice with a template.</p>
        </Card>
      ) : invoices.map(inv => (
        <Card key={inv.id} className="p-4 card-soft" data-testid={`invoice-row-${inv.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-semibold flex items-center gap-2">
                Invoice #{inv.id.slice(0, 8).toUpperCase()}
                {inv.recurringId && <Badge variant="outline" className="text-[10px]"><Repeat className="h-2.5 w-2.5 mr-0.5" />Recurring</Badge>}
                {inv.batchTag && <Badge variant="outline" className="text-[10px]"><Layers className="h-2.5 w-2.5 mr-0.5" />Batch</Badge>}
              </div>
              <div className="text-xs text-muted-foreground">{inv.clientName} · {new Date(inv.createdAt).toLocaleDateString()}</div>
              {inv.reviewStatus && <div className="text-xs font-medium">Review: {inv.reviewStatus.replaceAll('_',' ')}</div>}
              {inv.notes && <div className="text-xs text-muted-foreground line-clamp-1 italic">{inv.notes}</div>}
              <div className="flex gap-3 text-xs text-muted-foreground mt-1">
                <span>Sub ${inv.subtotal?.toFixed(2)}</span>
                <span>Tax ${inv.taxAmt?.toFixed(2)}</span>
              </div>
              {inv.lastSentAt && (
                <div className="text-[11px] text-sky-700 dark:text-sky-400 mt-1 flex items-center gap-1" data-testid={`invoice-sent-${inv.id}`}>
                  <Send className="h-3 w-3" />Sent via {inv.lastSentChannel || 'email'} on {new Date(inv.lastSentAt).toLocaleDateString()}
                </div>
              )}
              {inv.acceptedAt && (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1" data-testid={`invoice-accepted-${inv.id}`}>
                  ✓ Accepted by {inv.acceptedBy || inv.clientName} on {new Date(inv.acceptedAt).toLocaleDateString()}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={inv.status === 'paid' ? 'default' : 'secondary'} className={inv.status === 'paid' ? 'bg-green-500' : ''} data-testid={`invoice-status-${inv.id}`}>{inv.status}</Badge>
              <div className="text-xl font-bold">${inv.total?.toFixed?.(2)}</div>
              <Button size="sm" variant="outline" onClick={() => setPreview(inv)} data-testid={`invoice-preview-${inv.id}`}>
                <Eye className="h-4 w-4 mr-1" />Preview
              </Button>
              {inv.status !== 'paid' && !inv.acceptedAt && (
                <Button size="sm" variant="outline" onClick={() => setEdit(inv)} data-testid={`invoice-edit-${inv.id}`}>
                  <Pencil className="h-4 w-4 mr-1" />Edit
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => downloadDocPdf({ kind: 'invoice', doc: inv, pro: profile })} data-testid={`invoice-pdf-${inv.id}`}>
                <Download className="h-4 w-4 mr-1" />PDF
              </Button>
              <Button size="sm" variant="outline" onClick={() => setSending(inv)}
                className="text-primary border-primary/30 hover:bg-primary/5"
                data-testid={`invoice-send-${inv.id}`}>
                <Send className="h-4 w-4 mr-1" />Send
              </Button>
              {inv.status !== 'paid' && !inv.acceptedAt && !inv.clientId && !inv.leadId && (
                <Button size="sm" variant="outline" onClick={() => acceptInvoice(inv)}
                  className="text-emerald-700 border-emerald-300 hover:bg-emerald-50"
                  data-testid={`invoice-accept-${inv.id}`}>
                  <CheckCircle2 className="h-4 w-4 mr-1" />Accept
                </Button>
              )}
              {inv.status !== 'paid' && (
                <>
                  <Button size="sm" onClick={() => markPaid(inv.id)} className="btn-primary" data-testid={`invoice-paid-${inv.id}`}>
                    <CheckCircle2 className="h-4 w-4 mr-1" />Mark paid
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => deleteInvoice(inv)} className="text-red-600 hover:text-red-700" data-testid={`invoice-delete-${inv.id}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </>
              )}
              {inv.status === 'paid' && (
                <Button size="sm" variant="outline"
                  onClick={() => { setUnpayInv(inv); setUnpayReason(''); }}
                  className="text-amber-700 border-amber-300 hover:bg-amber-50"
                  data-testid={`invoice-unpay-${inv.id}`}>
                  <RotateCcw className="h-4 w-4 mr-1" />Un-mark paid
                </Button>
              )}
              {Array.isArray(inv.history) && inv.history.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setHistoryOpen(h => ({ ...h, [inv.id]: !h[inv.id] }))}
                  data-testid={`invoice-history-toggle-${inv.id}`}>
                  <HistoryIcon className="h-4 w-4 mr-1" />{inv.history.length}
                </Button>
              )}
            </div>
          </div>
          {historyOpen[inv.id] && <HistoryList entries={inv.history} testidPrefix={`invoice-history-${inv.id}`} />}
        </Card>
      ))}

      <PreviewDialog
        open={!!preview}
        onClose={() => setPreview(null)}
        title={preview ? `Invoice #${preview.id.slice(0, 8).toUpperCase()}` : 'Invoice'}
        subtitle={preview?.clientName && `Billed to ${preview.clientName}`}
        status={preview?.status}
        rows={preview ? [
          { label: 'Client',    value: preview.clientName || '—' },
          { label: 'Subtotal',  value: `$${Number(preview.subtotal || 0).toFixed(2)}` },
          { label: `Markup (${preview.markup || 0}%)`, value: `$${Number(preview.markupAmt || 0).toFixed(2)}` },
          { label: `Tax (${preview.tax || 0}%)`,       value: `$${Number(preview.taxAmt || 0).toFixed(2)}` },
        ] : []}
        items={toPreviewItems(preview?.lineItems)}
        total={preview?.total}
        notes={preview?.notes}
        onEdit={preview && preview.status !== 'paid' ? () => { setEdit(preview); setPreview(null); } : undefined}
      />

      <DocEditDialog
        open={!!edit}
        onClose={() => setEdit(null)}
        doc={edit}
        kind="invoice"
        onSaved={() => { setEdit(null); onRefresh?.(); }}
      />

      <DocEditDialog
        open={creating}
        onClose={() => setCreating(false)}
        doc={null}
        kind="invoice"
        createMode
        proId={profile?.id}
        onSaved={() => { setCreating(false); onRefresh?.(); }}
      />

      {/* Un-mark paid: reason required */}
      <Dialog open={!!unpayInv} onOpenChange={(o) => { if (!o) { setUnpayInv(null); setUnpayReason(''); } }}>
        <DialogContent data-testid="invoice-unpay-dialog">
          <DialogHeader>
            <DialogTitle>Un-mark invoice as paid</DialogTitle>
            <DialogDescription>
              The reason will be saved to the invoice&apos;s audit history.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Reason *</Label>
            <Textarea
              rows={3}
              value={unpayReason}
              onChange={e => setUnpayReason(e.target.value)}
              placeholder="e.g. Payment bounced, refunded by mistake, posted to wrong invoice…"
              data-testid="invoice-unpay-reason"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setUnpayInv(null); setUnpayReason(''); }}>Cancel</Button>
            <Button className="btn-primary" onClick={submitUnpay} data-testid="invoice-unpay-submit">
              <RotateCcw className="h-4 w-4 mr-1.5" />Un-mark as paid
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SendDocDialog
        open={!!sending}
        onClose={() => setSending(null)}
        doc={sending}
        kind="invoice"
        profile={profile}
        onSent={() => onRefresh?.()}
      />

      <TemplateManagerSection
        templates={templates}
        proId={profile?.id}
        onRefresh={onRefresh}
        kind="invoice"
      />
    </div>
  );
}
