'use client';

import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MapPin, Clock, Lock, Pencil, Copy, XCircle, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';

const BUDGETS  = ['Still planning', '$0-$200', '$200-$500', '$500-$1,500', '$1,500-$5,000', '$5,000+'];
const TIMINGS  = ['ASAP', 'This week', 'This month', 'Flexible'];

/* ─── helpers ─────────────────────────────────────────────────────────────── */
function fmt(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function StatusBadge({ lead }) {
  const unlocked = (lead.unlockCount ?? 0) > 0;
  const cancelled = lead.status === 'cancelled';
  const closed = lead.status === 'closed' || lead.slotsLeft === 0;
  if (cancelled) return <Badge variant="destructive" className="capitalize text-[10px]">Cancelled</Badge>;
  if (closed)    return <Badge variant="outline"     className="capitalize text-[10px]">Closed</Badge>;
  if (unlocked)  return <Badge                       className="capitalize text-[10px]">Active — pros interested</Badge>;
  return <Badge variant="secondary" className="capitalize text-[10px]">Pending</Badge>;
}

/* ─── main component ──────────────────────────────────────────────────────── */
export default function LeadDetailModal({ lead, onClose, onUpdated, currentUser, services }) {
  const [mode, setMode] = useState('view'); // 'view' | 'edit' | 'cancel-confirm' | 'duplicate-confirm'
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    details: lead?.details || '',
    budget:  lead?.budget  || '$200-$500',
    timing:  lead?.timing  || 'Flexible',
  });

  if (!lead) return null;

  const unlockCount  = lead.unlockCount ?? 0;
  const isLocked     = unlockCount > 0;               // at least one pro revealed
  const isCancelled  = lead.status === 'cancelled';
  const isClosed     = lead.status === 'closed' || lead.slotsLeft === 0;
  const canEdit      = !isLocked && !isCancelled && !isClosed;
  const canDuplicate = !isCancelled;
  const canCancel    = !isCancelled;

  const set = (k, v) => setEditForm(f => ({ ...f, [k]: v }));

  /* ── save edits ─────────────────────────────────────────────────────────── */
  const saveEdit = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || 'Save failed'); return; }
      toast.success('Request updated');
      onUpdated(data.lead ? { ...lead, ...data.lead } : lead);
      setMode('view');
    } catch { toast.error('Save failed'); }
    finally { setSaving(false); }
  };

  /* ── cancel request ─────────────────────────────────────────────────────── */
  const cancelRequest = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel' }),
      });
      if (!res.ok) { toast.error('Cancellation failed'); return; }
      toast.success('Request cancelled');
      onUpdated({ ...lead, status: 'cancelled' });
      onClose();
    } catch { toast.error('Cancellation failed'); }
    finally { setSaving(false); }
  };

  /* ── duplicate ──────────────────────────────────────────────────────────── */
  const duplicateLead = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId:    currentUser?.id,
          name:        currentUser?.name || lead.name,
          email:       currentUser?.email || lead.email,
          phone:       lead.phone || '',
          zip:         lead.zip,
          serviceId:   lead.serviceId,
          serviceSlug: lead.serviceSlug,
          details:     lead.details,
          budget:      lead.budget,
          timing:      lead.timing,
          consent:     true,
        }),
      });
      if (!res.ok) { toast.error('Duplication failed'); return; }
      toast.success('New request created as a copy');
      onUpdated(null); // signal parent to reload all
      onClose();
    } catch { toast.error('Duplication failed'); }
    finally { setSaving(false); }
  };

  const serviceName = lead.serviceSlug?.replace(/-/g, ' ') || 'Service';

  /* ── render ─────────────────────────────────────────────────────────────── */
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md" data-testid="lead-detail-modal">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 capitalize font-outfit">
            {serviceName}
            <StatusBadge lead={lead} />
          </DialogTitle>
        </DialogHeader>

        {/* ── View mode ────────────────────────────────────────────────────── */}
        {mode === 'view' && (
          <div className="space-y-4">
            {/* Meta row */}
            <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{lead.zip}</span>
              <span className="flex items-center gap-1"><Clock className="h-3 w-3" />Filed {fmt(lead.createdAt)}</span>
              {lead.timing && <span className="flex items-center gap-1">⏱ {lead.timing}</span>}
              {lead.budget && <span className="flex items-center gap-1">💰 {lead.budget}</span>}
            </div>

            {/* Details */}
            <div>
              <p className="text-xs font-semibold text-muted-foreground mb-1 uppercase tracking-wide">Project description</p>
              <p className="text-sm leading-relaxed">{lead.details || '—'}</p>
            </div>

            {/* Unlock progress */}
            <div className="rounded-xl border bg-muted/40 px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">Pros unlocked</span>
              </div>
              <div className="text-right">
                <span className="font-black text-xl">{unlockCount}</span>
                <span className="text-sm text-muted-foreground font-normal">/{lead.maxUnlocks || 5}</span>
              </div>
            </div>

            {/* Lock notice */}
            {isLocked && !isCancelled && !isClosed && (
              <div className="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span>A pro has unlocked your contact info — editing is no longer available. You can still cancel.</span>
              </div>
            )}

            {/* Action buttons */}
            {!isCancelled && (
              <div className="flex flex-wrap gap-2 pt-1">
                {canEdit && (
                  <Button size="sm" variant="outline" onClick={() => setMode('edit')} className="gap-1.5" data-testid="lead-edit-btn">
                    <Pencil className="h-3.5 w-3.5" />Edit
                  </Button>
                )}
                {canDuplicate && (
                  <Button size="sm" variant="outline" onClick={() => setMode('duplicate-confirm')} className="gap-1.5" data-testid="lead-duplicate-btn">
                    <Copy className="h-3.5 w-3.5" />Duplicate
                  </Button>
                )}
                {canCancel && (
                  <Button size="sm" variant="outline" onClick={() => setMode('cancel-confirm')}
                    className="gap-1.5 text-destructive border-destructive/40 hover:bg-destructive/10 ml-auto" data-testid="lead-cancel-btn">
                    <XCircle className="h-3.5 w-3.5" />Cancel request
                  </Button>
                )}
              </div>
            )}

            {isCancelled && (
              <p className="text-xs text-muted-foreground text-center pt-1">This request has been cancelled.</p>
            )}
          </div>
        )}

        {/* ── Edit mode ────────────────────────────────────────────────────── */}
        {mode === 'edit' && (
          <div className="space-y-4">
            <div>
              <Label>Project description</Label>
              <Textarea
                rows={4}
                value={editForm.details}
                onChange={e => set('details', e.target.value)}
                placeholder="Describe what you need…"
                data-testid="lead-edit-details"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Budget</Label>
                <Select value={editForm.budget} onValueChange={v => set('budget', v)}>
                  <SelectTrigger data-testid="lead-edit-budget"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {BUDGETS.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>When needed</Label>
                <Select value={editForm.timing} onValueChange={v => set('timing', v)}>
                  <SelectTrigger data-testid="lead-edit-timing"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {TIMINGS.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <Button variant="outline" onClick={() => setMode('view')} disabled={saving} className="flex-1">
                Discard
              </Button>
              <Button onClick={saveEdit} disabled={saving || !editForm.details.trim()} className="btn-primary flex-1" data-testid="lead-save-btn">
                {saving ? 'Saving…' : 'Save changes'}
              </Button>
            </div>
          </div>
        )}

        {/* ── Duplicate confirm ─────────────────────────────────────────────── */}
        {mode === 'duplicate-confirm' && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 p-4">
              <Copy className="h-4 w-4 mt-0.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <div className="text-sm text-blue-800 dark:text-blue-200">
                <p className="font-semibold mb-1">Create a copy of this request?</p>
                <p className="text-xs">A new <strong>{serviceName}</strong> request will be posted with the same details. Pros will be notified again.</p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setMode('view')} disabled={saving} className="flex-1">Back</Button>
              <Button onClick={duplicateLead} disabled={saving} className="btn-primary flex-1" data-testid="lead-duplicate-confirm-btn">
                {saving ? 'Duplicating…' : 'Yes, duplicate'}
              </Button>
            </div>
          </div>
        )}

        {/* ── Cancel confirm ────────────────────────────────────────────────── */}
        {mode === 'cancel-confirm' && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-lg bg-destructive/10 border border-destructive/30 p-4">
              <AlertTriangle className="h-4 w-4 mt-0.5 text-destructive shrink-0" />
              <div className="text-sm">
                <p className="font-semibold mb-1">Cancel this service request?</p>
                <p className="text-xs text-muted-foreground">
                  {isLocked
                    ? `${unlockCount} pro${unlockCount === 1 ? ' has' : 's have'} already unlocked your contact info. Cancelling will notify them and remove this request from the marketplace.`
                    : 'This will remove your request from the marketplace. No pros will be able to find it.'}
                  {' '}This action cannot be undone.
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setMode('view')} disabled={saving} className="flex-1">
                Keep request
              </Button>
              <Button
                onClick={cancelRequest}
                disabled={saving}
                variant="destructive"
                className="flex-1"
                data-testid="lead-cancel-confirm-btn"
              >
                {saving ? 'Cancelling…' : 'Yes, cancel request'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
