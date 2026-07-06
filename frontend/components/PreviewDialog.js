'use client';

/**
 * Shared read-only preview dialog for quotes & invoices.
 *
 * Usage:
 *   <PreviewDialog open={open} onClose={...} title="Quote #Q-123" rows={[
 *     { label: 'Client',      value: 'Atlas Plumbing' },
 *     { label: 'Total',       value: '$420', highlight: true },
 *   ]} items={[ { description, qty, price } ]} />
 *
 * Mobile-first, shadcn/ui Dialog + lucide icons. No external state.
 */

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Printer, X } from 'lucide-react';

export default function PreviewDialog({
  open,
  onClose,
  title = 'Preview',
  subtitle,
  rows = [],
  items = [],
  status,
  total,
  notes,
  onEdit,
}) {
  const print = () => {
    if (typeof window !== 'undefined') window.print();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose?.()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" data-testid="preview-dialog">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3">
            <div>
              <DialogTitle data-testid="preview-title">{title}</DialogTitle>
              {subtitle && <DialogDescription>{subtitle}</DialogDescription>}
            </div>
            {status && (
              <Badge variant="secondary" className="capitalize" data-testid="preview-status">
                {status}
              </Badge>
            )}
          </div>
        </DialogHeader>

        <div className="space-y-3 mt-2 text-sm">
          {/* Key/value rows */}
          {rows.length > 0 && (
            <div className="rounded-lg border bg-muted/20 divide-y" data-testid="preview-rows">
              {rows.map((r, i) => (
                <div key={i} className="flex justify-between gap-3 px-3 py-2">
                  <span className="text-muted-foreground">{r.label}</span>
                  <span className={r.highlight ? 'font-bold text-base' : 'font-medium'}>{r.value}</span>
                </div>
              ))}
            </div>
          )}

          {/* Line items */}
          {items.length > 0 && (
            <div data-testid="preview-items">
              <div className="grid grid-cols-12 text-[11px] uppercase tracking-wider text-muted-foreground mb-1 px-1">
                <span className="col-span-7">Item</span>
                <span className="col-span-2 text-right">Qty</span>
                <span className="col-span-3 text-right">Price</span>
              </div>
              <div className="rounded-lg border divide-y">
                {items.map((it, i) => (
                  <div key={i} className="grid grid-cols-12 px-3 py-2">
                    <span className="col-span-7 truncate">{it.description || it.name || 'Item'}</span>
                    <span className="col-span-2 text-right">{it.qty ?? 1}</span>
                    <span className="col-span-3 text-right font-mono">${Number(it.price || 0).toFixed(2)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Total */}
          {typeof total !== 'undefined' && (
            <div className="flex justify-between items-baseline px-3 py-2 rounded-lg bg-primary/5 border border-primary/20" data-testid="preview-total">
              <span className="text-sm font-medium">Total</span>
              <span className="text-2xl font-black">${Number(total).toFixed(2)}</span>
            </div>
          )}

          {notes && (
            <div className="text-xs text-muted-foreground whitespace-pre-wrap rounded-lg bg-muted/30 p-3" data-testid="preview-notes">
              {notes}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2 mt-4 print:hidden">
          <Button variant="outline" size="sm" onClick={print} data-testid="preview-print-btn">
            <Printer className="h-4 w-4 mr-1.5" />Print
          </Button>
          {onEdit && (
            <Button size="sm" onClick={onEdit} data-testid="preview-edit-btn">
              Edit
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={onClose} className="ml-auto" data-testid="preview-close-btn">
            <X className="h-4 w-4 mr-1.5" />Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
