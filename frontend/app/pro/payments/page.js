'use client';

/**
 * /pro/payments — full credit-transaction history with filter + export.
 *
 * Pulls from existing `GET /api/credits/history?proId=<id>` (no API changes).
 * Adds: status/type filters, date range, CSV/JSON download, print.
 */

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Download, Printer, FileJson, Receipt, Filter, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';

const TYPE_LABEL = {
  purchase:        'Purchase',
  reveal:          'Lead unlock',
  refund:          'Refund',
  auto_recharge:   'Auto-recharge',
  referral_bonus:  'Referral bonus',
};

const STATUSES = ['all', 'paid', 'refunded', 'pending'];
const TYPES    = ['all', ...Object.keys(TYPE_LABEL)];

export default function ProPaymentsPage() {
  const router = useRouter();
  const [profile, setProfile] = useState(null);
  const [txns, setTxns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ type: 'all', status: 'all', q: '', from: '', to: '' });

  useEffect(() => {
    const p = JSON.parse(localStorage.getItem('pl_profile') || 'null');
    const u = JSON.parse(localStorage.getItem('pl_user') || 'null');
    if (!u || u.role !== 'pro' || !p?.id) { router.push('/pro/login'); return; }
    setProfile(p);
    fetch('/api/credits/history?proId=' + p.id)
      .then((r) => r.json())
      .then((d) => setTxns(Array.isArray(d) ? d : []))
      .catch(() => toast.error('Failed to load payments'))
      .finally(() => setLoading(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = useMemo(() => {
    const fromTs = filters.from ? new Date(filters.from).getTime() : 0;
    const toTs   = filters.to   ? new Date(filters.to + 'T23:59:59').getTime() : Infinity;
    const q = filters.q.trim().toLowerCase();
    return txns.filter((t) => {
      if (filters.type !== 'all' && t.type !== filters.type) return false;
      if (filters.status !== 'all' && (t.status || (t.amount > 0 ? 'paid' : '')) !== filters.status) return false;
      const ts = new Date(t.createdAt).getTime();
      if (ts < fromTs || ts > toTs) return false;
      if (q && !JSON.stringify(t).toLowerCase().includes(q)) return false;
      return true;
    });
  }, [txns, filters]);

  const totals = useMemo(() => {
    let spent = 0;
    let earned = 0;
    for (const t of filtered) {
      if (typeof t.cost === 'number') spent += t.cost;
      if (t.amount > 0 && t.type !== 'purchase' && t.type !== 'auto_recharge') earned += t.amount;
    }
    return { spent: spent.toFixed(2), earned, count: filtered.length };
  }, [filtered]);

  const downloadCSV = () => {
    const headers = ['id', 'createdAt', 'type', 'amount', 'cost', 'discount', 'couponCode', 'status', 'paymentMethodId', 'leadId'];
    const escape = (v) => {
      if (v === null || v === undefined) return '';
      const s = String(v).replace(/"/g, '""');
      return /[",\n]/.test(s) ? `"${s}"` : s;
    };
    const lines = [headers.join(',')];
    filtered.forEach((t) => lines.push(headers.map((h) => escape(t[h])).join(',')));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), {
      href: url, download: `punchlistings-payments-${new Date().toISOString().slice(0, 10)}.csv`,
    });
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filtered.length} rows to CSV`);
  };

  const downloadJSON = () => {
    const blob = new Blob([JSON.stringify(filtered, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), {
      href: url, download: `punchlistings-payments-${new Date().toISOString().slice(0, 10)}.json`,
    });
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filtered.length} rows to JSON`);
  };

  return (
    <div className="min-h-screen bg-background pb-12 print:bg-white">
      <div className="print:hidden"><Header /></div>
      <div className="container mx-auto px-4 py-6 max-w-5xl">
        <div className="flex items-center gap-2 mb-4 print:hidden">
          <Button variant="ghost" size="sm" onClick={() => router.push('/pro/dashboard')} data-testid="back-btn">
            <ArrowLeft className="h-4 w-4 mr-1" />Dashboard
          </Button>
        </div>

        <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-black tracking-tight">Payment history</h1>
            <p className="text-sm text-muted-foreground">All credit purchases, lead unlocks, and bonuses.</p>
          </div>
          <div className="flex gap-2 print:hidden">
            <Button size="sm" variant="outline" onClick={downloadCSV} data-testid="export-csv-btn">
              <Download className="h-4 w-4 mr-1.5" />CSV
            </Button>
            <Button size="sm" variant="outline" onClick={downloadJSON} data-testid="export-json-btn">
              <FileJson className="h-4 w-4 mr-1.5" />JSON
            </Button>
            <Button size="sm" variant="outline" onClick={() => window.print()} data-testid="print-btn">
              <Printer className="h-4 w-4 mr-1.5" />Print
            </Button>
          </div>
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-3 gap-3 mb-4">
          <Card className="p-3 bg-muted/30 border-0" data-testid="summary-count">
            <div className="text-xs text-muted-foreground">Rows</div>
            <div className="text-2xl font-black">{totals.count}</div>
          </Card>
          <Card className="p-3 bg-muted/30 border-0" data-testid="summary-spent">
            <div className="text-xs text-muted-foreground">Spent (USD)</div>
            <div className="text-2xl font-black">${totals.spent}</div>
          </Card>
          <Card className="p-3 bg-muted/30 border-0" data-testid="summary-bonus">
            <div className="text-xs text-muted-foreground">Bonus credits</div>
            <div className="text-2xl font-black text-primary">+{totals.earned}</div>
          </Card>
        </div>

        {/* Filters */}
        <Card className="p-3 mb-4 print:hidden">
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-[160px]">
              <label className="text-xs text-muted-foreground">Search</label>
              <Input
                data-testid="filter-search"
                placeholder="leadId, coupon, …"
                value={filters.q}
                onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Type</label>
              <Select value={filters.type} onValueChange={(v) => setFilters((f) => ({ ...f, type: v }))}>
                <SelectTrigger data-testid="filter-type" className="w-[150px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TYPES.map((t) => <SelectItem key={t} value={t}>{t === 'all' ? 'All types' : TYPE_LABEL[t] || t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Status</label>
              <Select value={filters.status} onValueChange={(v) => setFilters((f) => ({ ...f, status: v }))}>
                <SelectTrigger data-testid="filter-status" className="w-[130px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">From</label>
              <Input type="date" value={filters.from} onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))} data-testid="filter-from" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">To</label>
              <Input type="date" value={filters.to} onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))} data-testid="filter-to" />
            </div>
            {(filters.q || filters.type !== 'all' || filters.status !== 'all' || filters.from || filters.to) && (
              <Button variant="ghost" size="sm" onClick={() => setFilters({ type: 'all', status: 'all', q: '', from: '', to: '' })} data-testid="filter-reset">
                Reset
              </Button>
            )}
          </div>
        </Card>

        {/* Table */}
        <Card className="overflow-hidden" data-testid="payments-table">
          <div className="grid grid-cols-12 px-3 py-2 text-[11px] uppercase tracking-wider text-muted-foreground border-b bg-muted/30">
            <span className="col-span-3">Date</span>
            <span className="col-span-3">Type</span>
            <span className="col-span-2 text-right">Credits</span>
            <span className="col-span-2 text-right">Cost</span>
            <span className="col-span-2 text-right">Status</span>
          </div>
          {loading && <div className="px-3 py-8 text-center text-sm text-muted-foreground">Loading…</div>}
          {!loading && filtered.length === 0 && (
            <div className="px-3 py-8 text-center text-sm text-muted-foreground" data-testid="payments-empty">No payments match the current filters.</div>
          )}
          <div className="divide-y">
            {filtered.map((t) => (
              <div key={t.id} className="grid grid-cols-12 px-3 py-2 text-sm items-center" data-testid={`payment-row-${t.id}`}>
                <span className="col-span-3 text-xs">{new Date(t.createdAt).toLocaleString()}</span>
                <span className="col-span-3 flex items-center gap-1.5">
                  <Receipt className="h-3.5 w-3.5 text-muted-foreground" />
                  {TYPE_LABEL[t.type] || t.type}
                  {t.couponCode && <Badge variant="outline" className="text-[10px]">{t.couponCode}</Badge>}
                </span>
                <span className={`col-span-2 text-right font-mono ${t.amount > 0 ? 'text-green-600' : 'text-amber-600'}`}>
                  {t.amount > 0 ? `+${t.amount}` : t.amount}
                </span>
                <span className="col-span-2 text-right font-mono">{typeof t.cost === 'number' ? `$${t.cost.toFixed(2)}` : '—'}</span>
                <span className="col-span-2 text-right">
                  <Badge variant={t.status === 'paid' ? 'secondary' : 'outline'} className="capitalize text-[10px]">
                    {t.status || (t.amount > 0 ? 'paid' : 'used')}
                  </Badge>
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
