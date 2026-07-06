'use client';

import { useEffect, useState, useCallback } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';
import {
  ShieldAlert, Flag, MessageSquareWarning, Gavel, RefreshCw, Check, X,
  Trash2, Pin, PinOff, EyeOff, Eye, ChevronRight, FileText, Paperclip, MessageSquare,
} from 'lucide-react';

function fmtDate(d) {
  if (!d) return '—';
  try { return new Date(d).toLocaleString(); } catch { return String(d); }
}

const DISPUTE_FILTERS = [
  { id: 'open',      label: 'Open',      tone: 'destructive' },
  { id: 'in_review', label: 'In review', tone: 'secondary' },
  { id: 'resolved',  label: 'Resolved',  tone: 'default' },
  { id: 'closed',    label: 'Closed',    tone: 'secondary' },
  { id: 'all',       label: 'All',       tone: 'outline' },
];

export default function ModerationTab({ adminId }) {
  const headers = adminId ? { 'x-actor-id': adminId } : {};

  // ── Disputes (formal) ───────────────────────────────────────────────
  const [disputes, setDisputes] = useState([]);
  const [disputeFilter, setDisputeFilter] = useState('open');
  const [resDialog, setResDialog] = useState(null);   // {id, current}
  const [resText, setResText] = useState('');
  const [detailDispute, setDetailDispute] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [savingExtra, setSavingExtra] = useState(false);

  // ── Reported posts ──────────────────────────────────────────────────
  const [reported, setReported] = useState([]);
  const [forumDisputes, setForumDisputes] = useState([]);
  const [removeDialog, setRemoveDialog] = useState(null);   // {postId, title}
  const [removeReason, setRemoveReason] = useState('');

  const [loading, setLoading] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [d, r, f] = await Promise.all([
        fetch('/api/disputes').then(x => x.json()),
        fetch('/api/forum/posts?reportedOnly=1&includeDisputes=1&includeRemoved=1', { headers }).then(x => x.json()),
        fetch('/api/forum/posts?category=disputes&includeRemoved=1', { headers }).then(x => x.json()),
      ]);
      setDisputes(Array.isArray(d) ? d : []);
      setReported(Array.isArray(r) ? r : []);
      setForumDisputes(Array.isArray(f) ? f : []);
    } catch {
      toast.error('Failed to load moderation queue');
    } finally {
      setLoading(false);
    }
  }, [adminId]); // eslint-disable-line

  useEffect(() => { loadAll(); }, [loadAll]);

  // ── Dispute actions ─────────────────────────────────────────────────
  const updateDispute = async (id, status, resolution) => {
    const res = await fetch('/api/disputes/' + id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, resolution, adminId }),
    });
    if (!res.ok) { toast.error('Failed to update help request'); return; }
    const data = await res.json().catch(() => ({}));
    toast.success(`Help request → ${status} · parties notified`);
    setResDialog(null); setResText('');
    if (detailDispute?.id === id && data?.dispute) setDetailDispute(data.dispute);
    loadAll();
  };

  const addNote = async () => {
    if (!detailDispute || !noteText.trim()) return;
    setSavingExtra(true);
    try {
      const res = await fetch('/api/disputes/' + detailDispute.id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminNote: noteText.trim(), adminId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error || 'Failed'); return; }
      toast.success('Note added');
      setNoteText('');
      setDetailDispute(data.dispute);
      loadAll();
    } finally { setSavingExtra(false); }
  };

  const attachEvidence = async () => {
    if (!detailDispute || !evidenceUrl.trim()) return;
    setSavingExtra(true);
    try {
      const res = await fetch('/api/disputes/' + detailDispute.id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ evidenceUrl: evidenceUrl.trim(), adminId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(data.error || 'Failed'); return; }
      toast.success('Evidence attached');
      setEvidenceUrl('');
      setDetailDispute(data.dispute);
      loadAll();
    } finally { setSavingExtra(false); }
  };

  // ── Forum post moderation ───────────────────────────────────────────
  const moderatePost = async (postId, action, reason = '') => {
    const res = await fetch('/api/forum/posts/' + postId, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ action, reason }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(data.error || 'Failed'); return; }
    toast.success(`Post ${action}d`);
    setRemoveDialog(null); setRemoveReason('');
    loadAll();
  };

  const hardDeletePost = async (postId, title) => {
    if (!window.confirm(`Permanently delete "${title}"? This cannot be undone.`)) return;
    const res = await fetch('/api/forum/posts/' + postId, { method: 'DELETE', headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(data.error || 'Failed'); return; }
    toast.success('Post deleted');
    loadAll();
  };

  const filteredDisputes = disputeFilter === 'all'
    ? disputes
    : disputes.filter(d => d.status === disputeFilter);

  const counts = {
    open:     disputes.filter(d => d.status === 'open').length,
    reported: reported.length,
    disputes: forumDisputes.filter(p => !p.isRemoved).length,
  };

  return (
    <div className="space-y-4" data-testid="moderation-tab">
      {/* KPI strip */}
      <div className="grid grid-cols-3 gap-3">
        <Card className="p-4 card-soft">
          <Gavel className="h-4 w-4 mb-1 text-primary" />
          <div className="text-2xl font-bold" data-testid="mod-stat-open-disputes">{counts.open}</div>
          <div className="text-xs text-muted-foreground">Open help requests</div>
        </Card>
        <Card className="p-4 card-soft">
          <Flag className="h-4 w-4 mb-1 text-red-500" />
          <div className="text-2xl font-bold" data-testid="mod-stat-reported">{counts.reported}</div>
          <div className="text-xs text-muted-foreground">Reported posts</div>
        </Card>
        <Card className="p-4 card-soft">
          <MessageSquareWarning className="h-4 w-4 mb-1 text-amber-500" />
          <div className="text-2xl font-bold" data-testid="mod-stat-forum-disputes">{counts.disputes}</div>
          <div className="text-xs text-muted-foreground">Forum help requests</div>
        </Card>
      </div>

      <div className="flex justify-end">
        <Button size="sm" variant="outline" onClick={loadAll} data-testid="mod-btn-refresh">
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </div>

      <Tabs defaultValue="disputes">
        <TabsList>
          <TabsTrigger value="disputes" data-testid="mod-subtab-disputes">
            Help <Badge variant="secondary" className="ml-1.5">{counts.open}</Badge>
          </TabsTrigger>
          <TabsTrigger value="reported" data-testid="mod-subtab-reported">
            Reported posts <Badge variant="secondary" className="ml-1.5">{counts.reported}</Badge>
          </TabsTrigger>
          <TabsTrigger value="forum-disputes" data-testid="mod-subtab-forum-disputes">
            Forum help <Badge variant="secondary" className="ml-1.5">{counts.disputes}</Badge>
          </TabsTrigger>
        </TabsList>

        {/* ── Disputes (formal) ─────────────────────────────────────── */}
        <TabsContent value="disputes" className="mt-4">
          <Card className="p-5 card-soft">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="font-semibold flex items-center gap-2">
                <Gavel className="h-4 w-4" /> Formal help requests ({filteredDisputes.length})
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {DISPUTE_FILTERS.map(f => (
                  <button
                    key={f.id}
                    onClick={() => setDisputeFilter(f.id)}
                    data-testid={`mod-filter-dispute-${f.id}`}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                      disputeFilter === f.id ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredDisputes.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">No help requests in this view.</p>
            ) : (
              <div className="space-y-3">
                {filteredDisputes.map(d => (
                  <Card key={d.id} className="p-4 border" data-testid={`dispute-row-${d.id}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <Badge variant={
                            d.status === 'open' ? 'destructive' :
                            d.status === 'resolved' ? 'default' : 'secondary'
                          }>{d.status}</Badge>
                          <div className="font-semibold truncate">{d.subject}</div>
                        </div>
                        <p className="text-sm text-muted-foreground mt-1 whitespace-pre-line">{d.description}</p>
                        <div className="text-[10px] text-muted-foreground/70 mt-1">
                          {fmtDate(d.createdAt)}{d.clientId ? ` · client ${d.clientId.slice(0, 8)}…` : ''}{d.proId ? ` · pro ${d.proId.slice(0, 8)}…` : ''}
                          {(d.timeline?.length || 0) > 0 && <span className="ml-1.5"> · {d.timeline.length} timeline event{d.timeline.length === 1 ? '' : 's'}</span>}
                        </div>
                        {d.resolution && (
                          <div className="text-sm mt-2 p-2 bg-muted/40 rounded">
                            <span className="font-medium">Resolution: </span>{d.resolution}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-col gap-2 shrink-0">
                        <Button
                          size="sm" variant="outline"
                          onClick={() => setDetailDispute(d)}
                          data-testid={`dispute-btn-details-${d.id}`}
                        >
                          <FileText className="h-3 w-3 mr-1" /> Details
                        </Button>
                        {d.status === 'open' && (
                          <>
                            <Button
                              size="sm" variant="outline"
                              onClick={() => updateDispute(d.id, 'in_review', '')}
                              data-testid={`dispute-btn-review-${d.id}`}
                            >
                              In Review
                            </Button>
                            <Button
                              size="sm" className="btn-primary"
                              onClick={() => { setResDialog({ id: d.id, current: 'resolve' }); setResText('Resolved by admin.'); }}
                              data-testid={`dispute-btn-resolve-${d.id}`}
                            >
                              <Check className="h-3 w-3 mr-1" /> Resolve
                            </Button>
                          </>
                        )}
                        {d.status === 'in_review' && (
                          <Button
                            size="sm" className="btn-primary"
                            onClick={() => { setResDialog({ id: d.id, current: 'resolve' }); setResText(d.resolution || 'Resolved by admin.'); }}
                            data-testid={`dispute-btn-resolve-${d.id}`}
                          >
                            <Check className="h-3 w-3 mr-1" /> Resolve
                          </Button>
                        )}
                        {d.status === 'resolved' && (
                          <Button
                            size="sm" variant="outline"
                            onClick={() => updateDispute(d.id, 'closed', d.resolution)}
                            data-testid={`dispute-btn-close-${d.id}`}
                          >
                            <X className="h-3 w-3 mr-1" /> Close
                          </Button>
                        )}
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>

        {/* ── Reported posts ────────────────────────────────────────── */}
        <TabsContent value="reported" className="mt-4">
          <Card className="p-5 card-soft">
            <h3 className="font-semibold flex items-center gap-2 mb-3">
              <Flag className="h-4 w-4 text-red-500" /> Reported posts ({reported.length})
            </h3>
            {reported.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">
                No reported posts. The queue is clean.
              </p>
            ) : (
              <div className="space-y-3" data-testid="mod-reported-list">
                {reported.map(p => <ReportedRow
                  key={p.id} post={p}
                  onClearReports={() => moderatePost(p.id, 'clearReports')}
                  onPin={() => moderatePost(p.id, p.isPinned ? 'unpin' : 'pin')}
                  onRemove={() => setRemoveDialog({ postId: p.id, title: p.title })}
                  onRestore={() => moderatePost(p.id, 'restore')}
                  onDelete={() => hardDeletePost(p.id, p.title)}
                />)}
              </div>
            )}
          </Card>
        </TabsContent>

        {/* ── Forum-disputes-category ───────────────────────────────── */}
        <TabsContent value="forum-disputes" className="mt-4">
          <Card className="p-5 card-soft">
            <h3 className="font-semibold flex items-center gap-2 mb-3">
              <MessageSquareWarning className="h-4 w-4 text-amber-500" /> Forum "Help" category ({forumDisputes.length})
            </h3>
            <p className="text-xs text-muted-foreground mb-3">
              Posts filed under the "disputes" category in the community forum. Not the same as formal
              dispute tickets — review and remove if abusive.
            </p>
            {forumDisputes.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">No forum-help posts.</p>
            ) : (
              <div className="space-y-3" data-testid="mod-forum-disputes-list">
                {forumDisputes.map(p => <ReportedRow
                  key={p.id} post={p}
                  onClearReports={() => moderatePost(p.id, 'clearReports')}
                  onPin={() => moderatePost(p.id, p.isPinned ? 'unpin' : 'pin')}
                  onRemove={() => setRemoveDialog({ postId: p.id, title: p.title })}
                  onRestore={() => moderatePost(p.id, 'restore')}
                  onDelete={() => hardDeletePost(p.id, p.title)}
                />)}
              </div>
            )}
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dispute detail dialog — notes, evidence, timeline */}
      <Dialog open={!!detailDispute} onOpenChange={(o) => { if (!o) { setDetailDispute(null); setNoteText(''); setEvidenceUrl(''); } }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="dispute-detail-dialog">
          {detailDispute && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Gavel className="h-4 w-4" /> {detailDispute.subject}
                </DialogTitle>
                <DialogDescription>
                  Status: <Badge variant={detailDispute.status === 'open' ? 'destructive' : detailDispute.status === 'resolved' ? 'default' : 'secondary'} className="ml-1">{detailDispute.status}</Badge>
                  <span className="ml-2 text-[11px]">{fmtDate(detailDispute.createdAt)}</span>
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div>
                  <div className="text-xs font-semibold text-muted-foreground mb-1">Original description</div>
                  <div className="text-sm p-3 bg-muted/40 rounded whitespace-pre-line">{detailDispute.description}</div>
                </div>

                {detailDispute.resolution && (
                  <div>
                    <div className="text-xs font-semibold text-muted-foreground mb-1">Resolution</div>
                    <div className="text-sm p-3 bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-900 rounded whitespace-pre-line">{detailDispute.resolution}</div>
                  </div>
                )}

                <div>
                  <div className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1">
                    <MessageSquare className="h-3 w-3" /> Timeline ({detailDispute.timeline?.length || 0})
                  </div>
                  {(detailDispute.timeline || []).length === 0 ? (
                    <p className="text-xs text-muted-foreground italic">No events yet. Add a note or attach evidence below.</p>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-auto" data-testid="dispute-timeline">
                      {[...(detailDispute.timeline || [])].reverse().map((ev) => (
                        <div key={ev.id} className="text-xs p-2 rounded border bg-muted/20" data-testid={`timeline-event-${ev.id}`}>
                          <div className="flex items-center gap-1.5 mb-0.5">
                            {ev.type === 'status_change' && <Badge variant="outline" className="text-[9px]">status</Badge>}
                            {ev.type === 'note' && <Badge variant="secondary" className="text-[9px]"><MessageSquare className="h-2.5 w-2.5 mr-1" />note</Badge>}
                            {ev.type === 'evidence' && <Badge variant="secondary" className="text-[9px]"><Paperclip className="h-2.5 w-2.5 mr-1" />evidence</Badge>}
                            <span className="text-[10px] text-muted-foreground">{fmtDate(ev.at)}</span>
                          </div>
                          {ev.type === 'status_change' && (
                            <div>Changed from <code className="text-[10px]">{ev.from}</code> → <code className="text-[10px]">{ev.to}</code></div>
                          )}
                          {ev.type === 'note' && <div className="whitespace-pre-line">{ev.body}</div>}
                          {ev.type === 'evidence' && (
                            <a href={ev.url} target="_blank" rel="noreferrer" className="text-primary hover:underline break-all">{ev.url}</a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t pt-3 space-y-2">
                  <Label className="text-xs">Add admin note (visible in timeline + emailed to parties)</Label>
                  <div className="flex gap-2">
                    <Textarea rows={2} value={noteText} onChange={e => setNoteText(e.target.value)} placeholder="Internal investigation update or message to parties…" data-testid="dispute-note-input" />
                    <Button size="sm" className="btn-primary self-end" onClick={addNote} disabled={savingExtra || !noteText.trim()} data-testid="dispute-note-add">
                      <MessageSquare className="h-3.5 w-3.5 mr-1.5" /> Add note
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-xs">Attach evidence URL (image, doc, link)</Label>
                  <div className="flex gap-2">
                    <Input value={evidenceUrl} onChange={e => setEvidenceUrl(e.target.value)} placeholder="https://…" data-testid="dispute-evidence-input" />
                    <Button size="sm" variant="outline" onClick={attachEvidence} disabled={savingExtra || !evidenceUrl.trim()} data-testid="dispute-evidence-add">
                      <Paperclip className="h-3.5 w-3.5 mr-1.5" /> Attach
                    </Button>
                  </div>
                </div>
              </div>

              <DialogFooter className="flex-wrap gap-2">
                {detailDispute.status !== 'closed' && detailDispute.status !== 'resolved' && (
                  <Button size="sm" variant="outline" onClick={() => updateDispute(detailDispute.id, 'in_review', detailDispute.resolution || '')} data-testid="dispute-detail-review">
                    Mark in review
                  </Button>
                )}
                {detailDispute.status !== 'resolved' && detailDispute.status !== 'closed' && (
                  <Button size="sm" className="btn-primary" onClick={() => { setResDialog({ id: detailDispute.id, current: 'resolve' }); setResText(detailDispute.resolution || 'Resolved by admin.'); }} data-testid="dispute-detail-resolve">
                    <Check className="h-3.5 w-3.5 mr-1.5" /> Resolve
                  </Button>
                )}
                {detailDispute.status === 'resolved' && (
                  <Button size="sm" variant="outline" onClick={() => updateDispute(detailDispute.id, 'closed', detailDispute.resolution || '')} data-testid="dispute-detail-close">
                    <X className="h-3.5 w-3.5 mr-1.5" /> Close
                  </Button>
                )}
                <Button variant="outline" onClick={() => setDetailDispute(null)}>Close panel</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Resolve dispute dialog */}
      <Dialog open={!!resDialog} onOpenChange={(open) => { if (!open) { setResDialog(null); setResText(''); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resolve dispute</DialogTitle>
            <DialogDescription>The resolution will be visible to both parties.</DialogDescription>
          </DialogHeader>
          <Textarea
            rows={5}
            value={resText}
            onChange={e => setResText(e.target.value)}
            placeholder="Explain how the dispute was resolved…"
            data-testid="mod-resolve-textarea"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => { setResDialog(null); setResText(''); }}>Cancel</Button>
            <Button
              className="btn-primary"
              onClick={() => updateDispute(resDialog.id, 'resolved', resText.trim() || 'Resolved by admin.')}
              data-testid="mod-resolve-confirm"
            >
              <Check className="h-4 w-4 mr-2" /> Confirm resolve
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remove (hide) post dialog */}
      <Dialog open={!!removeDialog} onOpenChange={(open) => { if (!open) { setRemoveDialog(null); setRemoveReason(''); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove forum post</DialogTitle>
            <DialogDescription>
              Hides the post from the public forum. You can restore it later from this same queue.
            </DialogDescription>
          </DialogHeader>
          <div className="text-sm font-medium truncate mb-1">
            {removeDialog?.title}
          </div>
          <Textarea
            rows={3}
            value={removeReason}
            onChange={e => setRemoveReason(e.target.value)}
            placeholder="Reason (visible in audit log)…"
            data-testid="mod-remove-reason"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => { setRemoveDialog(null); setRemoveReason(''); }}>Cancel</Button>
            <Button
              variant="destructive"
              onClick={() => moderatePost(removeDialog.postId, 'remove', removeReason.trim())}
              data-testid="mod-remove-confirm"
            >
              <EyeOff className="h-4 w-4 mr-2" /> Remove post
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ReportedRow({ post, onClearReports, onPin, onRemove, onRestore, onDelete }) {
  const [showReports, setShowReports] = useState(false);
  return (
    <Card className="p-4 border" data-testid={`mod-post-row-${post.id}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            {post.isPinned && <Badge variant="secondary" className="text-[10px]"><Pin className="h-2.5 w-2.5 mr-1" />Pinned</Badge>}
            {post.isRemoved && <Badge variant="destructive" className="text-[10px]"><EyeOff className="h-2.5 w-2.5 mr-1" />Removed</Badge>}
            {(post.reportCount || 0) > 0 && (
              <Badge variant="destructive" className="text-[10px]" data-testid={`mod-post-reportcount-${post.id}`}>
                <Flag className="h-2.5 w-2.5 mr-1" />{post.reportCount} report{post.reportCount === 1 ? '' : 's'}
              </Badge>
            )}
            <Badge variant="outline" className="text-[10px] capitalize">{post.category}</Badge>
          </div>
          <div className="font-semibold truncate">{post.title}</div>
          <p className="text-sm text-muted-foreground line-clamp-2 mt-0.5 whitespace-pre-line">{post.body}</p>
          <div className="text-[10px] text-muted-foreground/70 mt-1">
            {post.authorName} · <span className="capitalize">{post.authorRole}</span> · {fmtDate(post.createdAt)}
          </div>
          {(post.reports || []).length > 0 && (
            <div className="mt-2">
              <button
                onClick={() => setShowReports(s => !s)}
                className="text-xs text-primary hover:underline flex items-center gap-1"
                data-testid={`mod-post-toggle-reports-${post.id}`}
              >
                <ChevronRight className={`h-3 w-3 transition-transform ${showReports ? 'rotate-90' : ''}`} />
                {showReports ? 'Hide' : 'Show'} reports
              </button>
              {showReports && (
                <div className="mt-1.5 space-y-1.5">
                  {(post.reports || []).map((r, i) => (
                    <div key={i} className="text-[11px] p-2 rounded bg-muted/40 border">
                      <div className="font-mono text-muted-foreground">by {r.userId?.slice(0, 8)}… · {fmtDate(r.at)}</div>
                      {r.reason && <div className="mt-0.5">{r.reason}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5 shrink-0 w-32">
          {!post.isRemoved && (
            <Button size="sm" variant="outline" onClick={onPin} data-testid={`mod-post-btn-pin-${post.id}`}>
              {post.isPinned ? <><PinOff className="h-3 w-3 mr-1.5" /> Unpin</> : <><Pin className="h-3 w-3 mr-1.5" /> Pin</>}
            </Button>
          )}
          {(post.reports || []).length > 0 && !post.isRemoved && (
            <Button size="sm" variant="outline" onClick={onClearReports} data-testid={`mod-post-btn-clear-${post.id}`}>
              <Check className="h-3 w-3 mr-1.5" /> Clear flags
            </Button>
          )}
          {!post.isRemoved ? (
            <Button size="sm" variant="destructive" onClick={onRemove} data-testid={`mod-post-btn-remove-${post.id}`}>
              <EyeOff className="h-3 w-3 mr-1.5" /> Remove
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={onRestore} data-testid={`mod-post-btn-restore-${post.id}`}>
              <Eye className="h-3 w-3 mr-1.5" /> Restore
            </Button>
          )}
          <Button size="sm" variant="outline" className="text-red-600 hover:text-red-700" onClick={onDelete} data-testid={`mod-post-btn-delete-${post.id}`}>
            <Trash2 className="h-3 w-3 mr-1.5" /> Delete
          </Button>
        </div>
      </div>
    </Card>
  );
}
