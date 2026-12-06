'use client';

import { useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { FileText, Download, ArrowRight, Eye, Pencil, Trash2, CheckCircle2, History as HistoryIcon, Send } from 'lucide-react';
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

export default function QuotesTab({ quotes, templates, profile, onConverted, onRefresh }) {
  const [preview, setPreview] = useState(null);
  const [edit, setEdit] = useState(null);
  const [creating, setCreating] = useState(false);
  const [historyOpen, setHistoryOpen] = useState({}); // id → bool
  const [sending, setSending] = useState(null); // quote being sent

  const convertToInvoice = async (id) => {
    const res = await fetch('/api/quotes/' + id + '/convert', { method: 'POST' });
    if (res.ok) { toast.success('Converted to invoice!'); onConverted(); }
    else toast.error('Failed to convert');
  };

  const acceptQuote = async (q) => {
    if (!window.confirm(`Mark estimate #${q.id.slice(0,8).toUpperCase()} as accepted by ${q.clientName || 'the client'}?`)) return;
    const res = await fetch('/api/quotes/' + q.id + '/accept', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actorRole: 'pro', actorId: profile?.id, actorName: q.clientName }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(data.error || 'Failed to accept'); return; }
    toast.success('Estimate marked as accepted');
    onConverted?.();
  };

  const deleteQuote = async (q) => {
    if (!window.confirm(`Delete estimate #${q.id.slice(0, 8).toUpperCase()}? This cannot be undone.`)) return;
    const res = await fetch('/api/quotes/' + q.id, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(data.error || 'Failed to delete'); return; }
    toast.success('Estimate deleted');
    onConverted?.();
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-end mb-1">
        <Button size="sm" className="btn-primary" onClick={() => setCreating(true)} data-testid="new-estimate-btn">
          <FileText className="h-4 w-4 mr-1" /> New estimate
        </Button>
      </div>
      {quotes.length === 0 ? (
        <Card className="p-12 text-center">
          <FileText className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
          <p className="font-medium">No estimates yet</p>
          <p className="text-sm text-muted-foreground mt-1">Reveal a lead and create your first estimate.</p>
        </Card>
      ) : quotes.map(q => (
        <Card key={q.id} className="p-4 card-soft" data-testid={`quote-row-${q.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-semibold">Estimate #{q.id.slice(0, 8).toUpperCase()}</div>
              <div className="text-xs text-muted-foreground">For {q.clientName} · {q.lineItems.length} line items · {new Date(q.createdAt).toLocaleDateString()}</div>
              {q.reviewStatus && <div className="text-xs font-medium">Review: {q.reviewStatus.replaceAll('_',' ')}</div>}
              {q.notes && <div className="text-xs text-muted-foreground mt-1 line-clamp-1 italic">{q.notes}</div>}
              {q.lastSentAt && (
                <div className="text-[11px] text-sky-700 dark:text-sky-400 mt-1 flex items-center gap-1" data-testid={`quote-sent-${q.id}`}>
                  <Send className="h-3 w-3" />Sent via {q.lastSentChannel || 'email'} on {new Date(q.lastSentAt).toLocaleDateString()}
                </div>
              )}
              {q.acceptedAt && (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1" data-testid={`quote-accepted-${q.id}`}>
                  ✓ Accepted by {q.acceptedBy || q.clientName} on {new Date(q.acceptedAt).toLocaleDateString()}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={q.status === 'approved' ? 'default' : q.status === 'accepted' ? 'default' : 'secondary'}
                className={q.status === 'accepted' ? 'bg-emerald-600' : ''}
                data-testid={`quote-status-${q.id}`}>{q.status}</Badge>
              <div className="text-xl font-bold">${q.total?.toFixed?.(2)}</div>
              <Button size="sm" variant="outline" onClick={() => setPreview(q)} data-testid={`quote-preview-${q.id}`}>
                <Eye className="h-4 w-4 mr-1" />Preview
              </Button>
              {q.status !== 'approved' && !q.acceptedAt && (
                <Button size="sm" variant="outline" onClick={() => setEdit(q)} data-testid={`quote-edit-${q.id}`}>
                  <Pencil className="h-4 w-4 mr-1" />Edit
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => downloadDocPdf({ kind: 'estimate', doc: q, pro: profile })} data-testid={`quote-pdf-${q.id}`}>
                <Download className="h-4 w-4 mr-1" />PDF
              </Button>
              <Button size="sm" variant="outline" onClick={() => setSending(q)}
                className="text-primary border-primary/30 hover:bg-primary/5"
                data-testid={`quote-send-${q.id}`}>
                <Send className="h-4 w-4 mr-1" />Send
              </Button>
              {q.status !== 'approved' && q.status !== 'accepted' && !q.clientId && !q.leadId && (
                <Button size="sm" variant="outline" onClick={() => acceptQuote(q)}
                  className="text-emerald-700 border-emerald-300 hover:bg-emerald-50"
                  data-testid={`quote-accept-${q.id}`}>
                  <CheckCircle2 className="h-4 w-4 mr-1" />Accept
                </Button>
              )}
              {q.status !== 'approved' && (
                <>
                  <Button size="sm" onClick={() => convertToInvoice(q.id)} className="btn-primary" data-testid={`quote-convert-${q.id}`}>
                    To Invoice <ArrowRight className="h-4 w-4 ml-1" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => deleteQuote(q)} className="text-red-600 hover:text-red-700" data-testid={`quote-delete-${q.id}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </>
              )}
              {Array.isArray(q.history) && q.history.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setHistoryOpen(h => ({ ...h, [q.id]: !h[q.id] }))}
                  data-testid={`quote-history-toggle-${q.id}`}>
                  <HistoryIcon className="h-4 w-4 mr-1" />{q.history.length}
                </Button>
              )}
            </div>
          </div>
          {historyOpen[q.id] && <HistoryList entries={q.history} testidPrefix={`quote-history-${q.id}`} />}
        </Card>
      ))}

      <PreviewDialog
        open={!!preview}
        onClose={() => setPreview(null)}
        title={preview ? `Estimate #${preview.id.slice(0, 8).toUpperCase()}` : 'Estimate'}
        subtitle={preview?.clientName && `For ${preview.clientName}`}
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
        onEdit={preview && preview.status !== 'approved' ? () => { setEdit(preview); setPreview(null); } : undefined}
      />

      <DocEditDialog
        open={!!edit}
        onClose={() => setEdit(null)}
        doc={edit}
        kind="quote"
        onSaved={() => { setEdit(null); onConverted?.(); }}
      />

      <DocEditDialog
        open={creating}
        onClose={() => setCreating(false)}
        doc={null}
        kind="quote"
        createMode
        proId={profile?.id}
        onSaved={() => { setCreating(false); onConverted?.(); }}
      />

      <SendDocDialog
        open={!!sending}
        onClose={() => setSending(null)}
        doc={sending}
        kind="quote"
        profile={profile}
        onSent={() => onConverted?.()}
      />

      <TemplateManagerSection
        templates={templates}
        proId={profile?.id}
        onRefresh={onRefresh ?? onConverted}
      />
    </div>
  );
}
