'use client';

import { useEffect, useState, useCallback } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { ShieldCheck, ShieldAlert, RefreshCw, Check, X, Eye, AlertTriangle, Coins } from 'lucide-react';
import { toast } from 'sonner';

/**
 * Admin GuaranteesTab — refund-decision review queue + fraud flags.
 *
 *  /api/admin/guarantees?status=pending_review|applied|denied|all
 *  PATCH /api/admin/guarantees   — manual override
 */
export default function GuaranteesTab({ adminId }) {
  const [data, setData] = useState({ decisions: [], flags: [], stats: {} });
  const [status, setStatus] = useState('pending_review');
  const [loading, setLoading] = useState(false);
  const [actingOn, setActingOn] = useState(null); // decisionId
  const [reasonMap, setReasonMap] = useState({}); // decisionId → text

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/admin/guarantees?status=${status}&limit=100`, {
        headers: adminId ? { 'x-actor-id': adminId } : undefined,
      });
      const d = await r.json();
      if (!r.ok) { toast.error(d.error || 'Failed to load'); return; }
      setData(d);
    } finally { setLoading(false); }
  }, [status, adminId]);

  useEffect(() => { load(); }, [load]);

  const decide = async (decisionId, decision) => {
    setActingOn(decisionId);
    try {
      const reason = reasonMap[decisionId] || `Admin override: ${decision}`;
      const r = await fetch('/api/admin/guarantees', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(adminId ? { 'x-actor-id': adminId } : {}),
        },
        body: JSON.stringify({ decisionId, decision, reason }),
      });
      const d = await r.json();
      if (!r.ok) { toast.error(d.error || 'Failed'); return; }
      toast.success(`Decision applied (+${d.refundCredits} credits)`);
      load();
    } finally { setActingOn(null); }
  };

  const { stats, decisions, flags } = data;

  const decisionLabel = (d) => {
    if (d.decision === 'auto_full' || d.decision === 'admin_full') return { tone: 'text-emerald-700 border-emerald-300', label: 'Full refund' };
    if (d.decision === 'auto_partial' || d.decision === 'admin_partial') return { tone: 'text-amber-700 border-amber-300', label: 'Partial' };
    if (d.decision === 'auto_none' || d.decision === 'admin_none') return { tone: 'text-muted-foreground border-muted', label: 'No refund' };
    if (d.decision === 'manual_review') return { tone: 'text-blue-700 border-blue-300', label: 'Needs review' };
    return { tone: '', label: d.decision };
  };

  return (
    <div className="space-y-4">
      {/* Stats strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Card className="p-4 card-soft" data-testid="guarantee-stat-pending-review">
          <AlertTriangle className="h-4 w-4 mb-1 text-blue-600" />
          <div className="text-2xl font-bold">{stats?.pendingReview ?? 0}</div>
          <div className="text-xs text-muted-foreground">Pending review</div>
        </Card>
        <Card className="p-4 card-soft">
          <ShieldCheck className="h-4 w-4 mb-1 text-emerald-600" />
          <div className="text-2xl font-bold">{stats?.autoFull ?? 0}</div>
          <div className="text-xs text-muted-foreground">Auto full refunds</div>
        </Card>
        <Card className="p-4 card-soft">
          <Coins className="h-4 w-4 mb-1 text-amber-600" />
          <div className="text-2xl font-bold">{stats?.autoPartial ?? 0}</div>
          <div className="text-xs text-muted-foreground">Auto partial</div>
        </Card>
        <Card className="p-4 card-soft">
          <X className="h-4 w-4 mb-1 text-muted-foreground" />
          <div className="text-2xl font-bold">{stats?.autoNone ?? 0}</div>
          <div className="text-xs text-muted-foreground">Auto denied</div>
        </Card>
        <Card className="p-4 card-soft" data-testid="guarantee-stat-flags">
          <ShieldAlert className="h-4 w-4 mb-1 text-rose-600" />
          <div className="text-2xl font-bold">{stats?.openFlags ?? 0}</div>
          <div className="text-xs text-muted-foreground">Open fraud flags</div>
        </Card>
      </div>

      <div className="flex items-center justify-between">
        <h3 className="font-semibold flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />Refund decisions
        </h3>
        <Button size="sm" variant="outline" onClick={load} disabled={loading} data-testid="admin-guarantee-refresh">
          <RefreshCw className={`h-4 w-4 mr-1 ${loading ? 'animate-spin' : ''}`} />Refresh
        </Button>
      </div>

      <Tabs value={status} onValueChange={setStatus}>
        <TabsList>
          <TabsTrigger value="pending_review" data-testid="filter-pending">Pending review</TabsTrigger>
          <TabsTrigger value="applied" data-testid="filter-applied">Applied</TabsTrigger>
          <TabsTrigger value="all" data-testid="filter-all">All</TabsTrigger>
        </TabsList>

        <TabsContent value={status} className="mt-3 space-y-2">
          {decisions.length === 0 ? (
            <Card className="p-10 text-center">
              <ShieldCheck className="h-8 w-8 mx-auto mb-2 text-muted-foreground opacity-40" />
              <p className="text-sm text-muted-foreground">No decisions in this bucket.</p>
            </Card>
          ) : decisions.map(d => {
            const lbl = decisionLabel(d);
            return (
              <Card key={d.id} className="p-4 card-soft" data-testid={`decision-row-${d.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className={lbl.tone}>{lbl.label}</Badge>
                      <span className="text-sm font-medium">
                        {d.pro?.businessName || d.pro?.ownerName || `Pro ${d.proId?.slice(0, 8)}`}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        · Lead {d.leadId?.slice(0, 8)}{d.lead?.serviceSlug && ` · ${d.lead.serviceSlug}`}{d.lead?.zip && ` · ZIP ${d.lead.zip}`}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">{d.reason}</div>
                    {d.factors && (
                      <div className="text-[11px] text-muted-foreground mt-1 grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-0.5">
                        <span>Cost: {d.factors.creditCost ?? '—'} cr</span>
                        <span>Contact: {d.factors.contactAttempts ?? 0}× {d.factors.contactedWithinSLA ? '(in SLA)' : d.factors.contactedLate ? '(late)' : '(none)'}</span>
                        <span>Response: {d.factors.respondAttempts ?? 0}×</span>
                        {d.factors.hasFraud && <span className="text-rose-600">Fraud flag</span>}
                        {d.factors.abuseScore > 0 && <span>Abuse {d.factors.abuseScore}</span>}
                      </div>
                    )}
                    <div className="text-[11px] text-muted-foreground mt-1">
                      {d.appliedAt ? `Applied ${new Date(d.appliedAt).toLocaleString()}` : `Created ${new Date(d.createdAt).toLocaleString()}`}
                      {d.adminOverride && ' · admin override'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant="outline" className="text-emerald-700 border-emerald-300">
                      +{d.refundCredits ?? 0} cr
                    </Badge>
                  </div>
                </div>

                {d.status === 'pending_review' && (
                  <div className="mt-3 border-t pt-3 space-y-2">
                    <Textarea
                      placeholder="Reason for override (shown to pro)…"
                      value={reasonMap[d.id] || ''}
                      onChange={e => setReasonMap(m => ({ ...m, [d.id]: e.target.value }))}
                      rows={2}
                      data-testid={`reason-${d.id}`}
                    />
                    <div className="flex flex-wrap gap-2 justify-end">
                      <Button size="sm" variant="outline" disabled={actingOn === d.id} onClick={() => decide(d.id, 'admin_none')} data-testid={`decide-none-${d.id}`}>
                        <X className="h-4 w-4 mr-1" />Deny refund
                      </Button>
                      <Button size="sm" variant="outline" disabled={actingOn === d.id} onClick={() => decide(d.id, 'admin_partial')} data-testid={`decide-partial-${d.id}`}>
                        Partial (50%)
                      </Button>
                      <Button size="sm" className="btn-primary" disabled={actingOn === d.id} onClick={() => decide(d.id, 'admin_full')} data-testid={`decide-full-${d.id}`}>
                        <Check className="h-4 w-4 mr-1" />Full refund
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </TabsContent>
      </Tabs>

      {/* Fraud flags */}
      {flags?.length > 0 && (
        <div>
          <h3 className="font-semibold mt-6 mb-2 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-600" />Open fraud / abuse flags
          </h3>
          <div className="space-y-2">
            {flags.map(f => (
              <Card key={f.id} className="p-3 card-soft" data-testid={`flag-${f.id}`}>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-sm">
                    <Badge variant="outline" className="text-rose-700 border-rose-300 mr-2">{f.targetType}</Badge>
                    <span className="font-mono text-xs">{f.targetId?.slice(0, 8)}</span>
                    <span className="text-muted-foreground ml-2">{f.details || f.flagType}</span>
                  </div>
                  <Badge variant="outline" className="text-rose-700 border-rose-300">Score {f.score}</Badge>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
