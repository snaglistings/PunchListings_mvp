'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ShieldCheck, ShieldAlert, RefreshCw, Clock, CheckCircle2, XCircle, AlertTriangle, Coins } from 'lucide-react';
import { toast } from 'sonner';
import GuaranteeBadges from '@/components/GuaranteeBadges';

/**
 * ProGuaranteesTab — surfaces refund-eligibility for every revealed lead.
 *
 * Per-lead workflow:
 *   1. Pro reveals a guaranteed lead.
 *   2. We dry-run `/api/leads/[id]/refund/evaluate` to show the projected outcome
 *      and the eligibleAt timestamp (73h after reveal).
 *   3. Once eligibleAt passes, the pro can hit "Process refund" to apply the
 *      decision. The auto-worker also runs it in the background.
 */
export default function ProGuaranteesTab({ leads, profile, onRefresh }) {
  const [decisions, setDecisions] = useState({});      // leadId → evaluation
  const [history, setHistory] = useState([]);           // applied refunds
  const [loading, setLoading] = useState(false);
  const [processing, setProcessing] = useState(null);   // leadId currently processing

  // Only revealed guaranteed leads belong here. Memoised so the useCallback
  // below has a stable identity reference for its dep array.
  const eligible = useMemo(
    () => leads.filter(l =>
      l.leadType === 'guaranteed' && (l.revealedBy || []).includes(profile.id)
    ),
    [leads, profile.id]
  );

  const loadAll = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    try {
      // Per-lead refund evaluation
      const results = await Promise.all(eligible.map(async l => {
        try {
          const r = await fetch(`/api/leads/${l.id}/refund/evaluate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ proId: profile.id }),
          });
          const d = await r.json();
          return [l.id, d];
        } catch (e) {
          console.warn(`[GuaranteesTab] refund/evaluate failed for ${l.id}:`, e?.message);
          return [l.id, null];
        }
      }));
      setDecisions(Object.fromEntries(results));

      // Past refund credit txns
      const txn = await fetch(`/api/credits/history?proId=${profile.id}`)
        .then(r => r.json())
        .catch((e) => { console.warn('[GuaranteesTab] credits/history failed:', e?.message); return []; });
      setHistory(Array.isArray(txn) ? txn.filter(t => t.type === 'refund') : []);
    } finally {
      setLoading(false);
    }
  }, [eligible, profile?.id]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const processRefund = async (lead) => {
    setProcessing(lead.id);
    try {
      const r = await fetch(`/api/leads/${lead.id}/refund/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proId: profile.id }),
      });
      const d = await r.json();
      if (!r.ok) { toast.error(d.error || 'Refund failed'); return; }
      if (d.alreadyProcessed) {
        toast.info('Already processed: ' + d.decision);
      } else if (d.readyAt) {
        toast.info(`Not ready yet — eligible at ${new Date(d.readyAt).toLocaleString()}`);
      } else if (d.decision === 'manual_review') {
        toast.info('Submitted for admin review.');
      } else if (d.refundCredits > 0) {
        toast.success(`+${d.refundCredits} credits refunded`);
        onRefresh?.();
      } else {
        toast(d.reason || 'No refund granted', { description: d.decision });
      }
      await loadAll();
    } finally {
      setProcessing(null);
    }
  };

  const totalRefunded = history.reduce((s, h) => s + (Number(h.amount) || 0), 0);

  return (
    <div className="space-y-4">
      {/* Summary strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card className="p-4 card-soft" data-testid="guarantee-stat-active">
          <ShieldCheck className="h-4 w-4 mb-1 text-emerald-600" />
          <div className="text-2xl font-bold">{eligible.length}</div>
          <div className="text-xs text-muted-foreground">Guaranteed leads revealed</div>
        </Card>
        <Card className="p-4 card-soft" data-testid="guarantee-stat-refunded">
          <Coins className="h-4 w-4 mb-1 text-amber-600" />
          <div className="text-2xl font-bold">{totalRefunded}</div>
          <div className="text-xs text-muted-foreground">Credits refunded (lifetime)</div>
        </Card>
        <Card className="p-4 card-soft" data-testid="guarantee-stat-pending">
          <Clock className="h-4 w-4 mb-1 text-blue-600" />
          <div className="text-2xl font-bold">
            {Object.values(decisions).filter(d => d && !d.readyToProcess && !d.alreadyProcessed).length}
          </div>
          <div className="text-xs text-muted-foreground">Awaiting eval window</div>
        </Card>
        <Card className="p-4 card-soft" data-testid="guarantee-stat-ready">
          <CheckCircle2 className="h-4 w-4 mb-1 text-emerald-600" />
          <div className="text-2xl font-bold">
            {Object.values(decisions).filter(d => d && d.readyToProcess && !d.alreadyProcessed && d.refundCredits > 0).length}
          </div>
          <div className="text-xs text-muted-foreground">Ready to refund</div>
        </Card>
      </div>

      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-semibold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />Guaranteed leads
          </h3>
          <p className="text-xs text-muted-foreground">
            Guaranteed leads refund automatically if the client doesn't engage within 72h after your timely outreach.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={loadAll} disabled={loading} data-testid="guarantee-refresh">
          <RefreshCw className={`h-4 w-4 mr-1 ${loading ? 'animate-spin' : ''}`} />Refresh
        </Button>
      </div>

      {eligible.length === 0 ? (
        <Card className="p-12 text-center">
          <ShieldCheck className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
          <p className="font-medium">No guaranteed leads yet</p>
          <p className="text-sm text-muted-foreground mt-1">
            High-intent verified leads will appear here with the Guaranteed badge — and qualify for automatic refunds.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {eligible.map(l => {
            const d = decisions[l.id];
            const ready = d?.readyToProcess && !d?.alreadyProcessed;
            const done  = d?.alreadyProcessed;
            return (
              <Card key={l.id} className="p-4 card-soft" data-testid={`guarantee-row-${l.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold">{l.service?.name || l.serviceSlug || 'Service'}</span>
                      <span className="text-xs text-muted-foreground">ZIP {l.zip}</span>
                      <span className="text-xs text-muted-foreground">
                        · Revealed {new Date(l.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="mt-1.5">
                      <GuaranteeBadges
                        leadType={l.leadType}
                        intentScore={l.intentScore}
                        verifiedEmail={l.verifiedEmail}
                        verifiedPhone={l.verifiedPhone}
                        maxBuyers={l.maxUnlocks}
                        unlockCount={l.unlockCount}
                        compact
                      />
                    </div>
                    {d && (
                      <div className="text-xs mt-2">
                        {done ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-3 w-3" />
                            Already processed — {d.decision} ({d.refundCredits} credits)
                          </span>
                        ) : ready ? (
                          d.refundCredits > 0 ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="h-3 w-3" />
                              Eligible: +{d.refundCredits} credits — {d.reason}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <XCircle className="h-3 w-3" />Not refundable — {d.reason}
                            </span>
                          )
                        ) : d.eligibleAt ? (
                          <span className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400">
                            <Clock className="h-3 w-3" />
                            Eligible at {new Date(d.eligibleAt).toLocaleString()}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">{d.reason || d.error || '—'}</span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant={ready && d.refundCredits > 0 ? 'default' : 'outline'}
                      disabled={!d || done || processing === l.id || (!ready && !done) || d?.refundCredits === 0}
                      onClick={() => processRefund(l)}
                      data-testid={`guarantee-process-${l.id}`}
                      className={ready && d.refundCredits > 0 ? 'btn-primary' : ''}
                    >
                      {processing === l.id ? 'Processing…' : done ? 'Processed' : ready ? 'Process refund' : 'Pending eval'}
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* History — last 10 refunds */}
      {history.length > 0 && (
        <Card className="p-4 card-soft mt-4">
          <h3 className="font-semibold mb-2 text-sm flex items-center gap-2">
            <Coins className="h-3.5 w-3.5" />Refund history
          </h3>
          <div className="space-y-1">
            {history.slice(0, 10).map(h => (
              <div key={h.id} className="flex items-center justify-between text-xs py-1 border-b last:border-0">
                <div className="truncate text-muted-foreground">{h.note || 'Guarantee refund'}</div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant="outline" className="text-emerald-700 border-emerald-300">+{h.amount}</Badge>
                  <span className="text-muted-foreground">{new Date(h.createdAt).toLocaleDateString()}</span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
