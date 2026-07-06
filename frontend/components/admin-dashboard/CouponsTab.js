'use client';

import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Plus, Trash2, RefreshCw, TicketPercent, History, Copy } from 'lucide-react';

function fmtDate(d) {
  if (!d) return '—';
  try { return new Date(d).toLocaleString(); } catch { return String(d); }
}

function couponStatus(c) {
  if (c.disabled) return { label: 'disabled', tone: 'secondary' };
  if (c.expiresAt && new Date(c.expiresAt).getTime() < Date.now()) return { label: 'expired', tone: 'secondary' };
  if (c.maxUses && c.timesUsed >= c.maxUses) return { label: 'exhausted', tone: 'secondary' };
  return { label: 'active', tone: 'default' };
}

export default function CouponsTab({ adminId }) {
  const [coupons, setCoupons] = useState([]);
  const [audit, setAudit] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeOnly, setActiveOnly] = useState(false);
  const [form, setForm] = useState({
    code: '',
    discountType: 'percent', // 'percent' | 'amount'
    discountValue: '',
    maxUses: '',
    expiresAt: '',
    appliesTo: 'credits',
  });
  const [creating, setCreating] = useState(false);

  const headers = adminId ? { 'x-actor-id': adminId } : {};

  const load = async () => {
    if (!adminId) return;
    setLoading(true);
    try {
      const qs = activeOnly ? '?activeOnly=1' : '';
      const [rows, log] = await Promise.all([
        fetch('/api/admin/coupons' + qs, { headers }).then(r => r.json()),
        fetch('/api/admin/audit-log?action=coupon.create&limit=50', { headers })
          .then(r => r.json())
          .then(async (a) => {
            // merge with delete events
            const del = await fetch('/api/admin/audit-log?action=coupon.delete&limit=50', { headers }).then(r => r.json());
            const all = [...(Array.isArray(a) ? a : []), ...(Array.isArray(del) ? del : [])];
            return all.sort((x, y) => new Date(y.at) - new Date(x.at)).slice(0, 30);
          }),
      ]);
      setCoupons(Array.isArray(rows) ? rows : []);
      setAudit(Array.isArray(log) ? log : []);
    } catch (e) {
      toast.error('Failed to load coupons');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [adminId, activeOnly]);

  const onCreate = async () => {
    if (!form.code.trim()) { toast.error('Code is required'); return; }
    const v = Number(form.discountValue);
    if (!v || v <= 0) { toast.error('Discount value must be > 0'); return; }
    if (form.discountType === 'percent' && v > 100) { toast.error('Percent off must be ≤ 100'); return; }

    setCreating(true);
    try {
      const body = {
        code: form.code.trim().toUpperCase(),
        percentOff: form.discountType === 'percent' ? v : 0,
        amountOff:  form.discountType === 'amount'  ? v : 0,
        maxUses:    form.maxUses ? Number(form.maxUses) : 0,
        expiresAt:  form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
        appliesTo:  form.appliesTo,
      };
      const res = await fetch('/api/admin/coupons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || 'Failed to create'); return; }
      toast.success(`Coupon ${data.code} created`);
      setForm({ code: '', discountType: 'percent', discountValue: '', maxUses: '', expiresAt: '', appliesTo: 'credits' });
      load();
    } catch (e) {
      toast.error('Network error');
    } finally {
      setCreating(false);
    }
  };

  const onDelete = async (code) => {
    if (!window.confirm(`Delete coupon ${code}? This cannot be undone.`)) return;
    try {
      const res = await fetch('/api/admin/coupons?code=' + encodeURIComponent(code), {
        method: 'DELETE',
        headers,
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || 'Failed'); return; }
      toast.success(`Coupon ${code} deleted`);
      load();
    } catch {
      toast.error('Network error');
    }
  };

  const copyCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success('Copied ' + code);
    } catch {
      toast.error('Could not copy');
    }
  };

  const stats = {
    total: coupons.length,
    active: coupons.filter(c => couponStatus(c).label === 'active').length,
    redemptions: coupons.reduce((s, c) => s + (c.timesUsed || 0), 0),
  };

  return (
    <div className="space-y-4" data-testid="admin-coupons-tab">
      {/* KPI strip */}
      <div className="grid grid-cols-3 gap-3">
        <Card className="p-4 card-soft">
          <TicketPercent className="h-4 w-4 mb-1 text-primary" />
          <div className="text-2xl font-bold" data-testid="coupons-stat-total">{stats.total}</div>
          <div className="text-xs text-muted-foreground">Total coupons</div>
        </Card>
        <Card className="p-4 card-soft">
          <Badge variant="default" className="mb-1">active</Badge>
          <div className="text-2xl font-bold" data-testid="coupons-stat-active">{stats.active}</div>
          <div className="text-xs text-muted-foreground">Currently redeemable</div>
        </Card>
        <Card className="p-4 card-soft">
          <History className="h-4 w-4 mb-1 text-primary" />
          <div className="text-2xl font-bold" data-testid="coupons-stat-redemptions">{stats.redemptions}</div>
          <div className="text-xs text-muted-foreground">Total redemptions</div>
        </Card>
      </div>

      {/* Create form */}
      <Card className="p-5 card-soft" data-testid="coupon-create-card">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold flex items-center gap-2"><Plus className="h-4 w-4" /> Create coupon</h3>
        </div>
        <div className="grid md:grid-cols-6 gap-3">
          <div className="md:col-span-2">
            <Label>Code</Label>
            <Input
              data-testid="coupon-input-code"
              value={form.code}
              onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })}
              placeholder="WELCOME10"
              className="uppercase"
            />
            <p className="text-[10px] text-muted-foreground mt-1">A–Z, 0–9, _, – (3–32 chars)</p>
          </div>
          <div>
            <Label>Type</Label>
            <Select value={form.discountType} onValueChange={(v) => setForm({ ...form, discountType: v })}>
              <SelectTrigger data-testid="coupon-select-type"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="percent">% off</SelectItem>
                <SelectItem value="amount">$ off</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>{form.discountType === 'percent' ? 'Percent' : 'Amount'}</Label>
            <Input
              data-testid="coupon-input-value"
              type="number"
              min="1"
              max={form.discountType === 'percent' ? 100 : undefined}
              value={form.discountValue}
              onChange={e => setForm({ ...form, discountValue: e.target.value })}
              placeholder={form.discountType === 'percent' ? '10' : '5'}
            />
          </div>
          <div>
            <Label>Max uses</Label>
            <Input
              data-testid="coupon-input-max-uses"
              type="number"
              min="0"
              value={form.maxUses}
              onChange={e => setForm({ ...form, maxUses: e.target.value })}
              placeholder="0 = unlimited"
            />
          </div>
          <div>
            <Label>Expires at</Label>
            <Input
              data-testid="coupon-input-expires"
              type="datetime-local"
              value={form.expiresAt}
              onChange={e => setForm({ ...form, expiresAt: e.target.value })}
            />
          </div>
          <div>
            <Label>Applies to</Label>
            <Select value={form.appliesTo} onValueChange={(v) => setForm({ ...form, appliesTo: v })}>
              <SelectTrigger data-testid="coupon-select-applies-to"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="credits">Credit purchases</SelectItem>
                <SelectItem value="all">All purchases</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="mt-4 flex justify-end">
          <Button onClick={onCreate} disabled={creating} className="btn-primary" data-testid="coupon-btn-create">
            <Plus className="h-4 w-4 mr-2" /> {creating ? 'Creating…' : 'Create coupon'}
          </Button>
        </div>
      </Card>

      {/* Coupons table */}
      <Card className="p-5 card-soft">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="font-semibold">All coupons ({coupons.length})</h3>
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted-foreground flex items-center gap-1.5">
              <input
                type="checkbox"
                data-testid="coupon-filter-active-only"
                checked={activeOnly}
                onChange={e => setActiveOnly(e.target.checked)}
              />
              Active only
            </label>
            <Button size="sm" variant="outline" onClick={load} data-testid="coupon-btn-refresh">
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground border-b">
              <tr>
                <th className="text-left py-2 pr-3">Code</th>
                <th className="text-left py-2 pr-3">Discount</th>
                <th className="text-left py-2 pr-3">Usage</th>
                <th className="text-left py-2 pr-3">Expires</th>
                <th className="text-left py-2 pr-3">Applies to</th>
                <th className="text-left py-2 pr-3">Status</th>
                <th className="text-right py-2">Actions</th>
              </tr>
            </thead>
            <tbody data-testid="coupons-table-body">
              {coupons.length === 0 && (
                <tr><td colSpan={7} className="py-6 text-center text-muted-foreground text-sm">No coupons yet. Create one above.</td></tr>
              )}
              {coupons.map(c => {
                const s = couponStatus(c);
                const discount = c.percentOff
                  ? `${c.percentOff}% off`
                  : `$${Number(c.amountOff || 0).toFixed(2)} off`;
                return (
                  <tr key={c.code} className="border-b last:border-0" data-testid={`coupon-row-${c.code}`}>
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold">{c.code}</span>
                        <button
                          onClick={() => copyCode(c.code)}
                          className="text-muted-foreground hover:text-primary"
                          title="Copy"
                          data-testid={`coupon-copy-${c.code}`}
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                    <td className="py-2 pr-3">{discount}</td>
                    <td className="py-2 pr-3">
                      {c.timesUsed || 0}{c.maxUses ? ` / ${c.maxUses}` : ''}
                    </td>
                    <td className="py-2 pr-3">{fmtDate(c.expiresAt)}</td>
                    <td className="py-2 pr-3">{c.appliesTo || 'credits'}</td>
                    <td className="py-2 pr-3">
                      <Badge variant={s.tone} data-testid={`coupon-status-${c.code}`}>{s.label}</Badge>
                    </td>
                    <td className="py-2 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onDelete(c.code)}
                        data-testid={`coupon-btn-delete-${c.code}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Delete
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Audit log */}
      <Card className="p-5 card-soft">
        <h3 className="font-semibold mb-3 flex items-center gap-2"><History className="h-4 w-4" /> Recent coupon activity</h3>
        {audit.length === 0 ? (
          <p className="text-sm text-muted-foreground">No coupon audit entries yet.</p>
        ) : (
          <div className="space-y-2 max-h-80 overflow-auto" data-testid="coupons-audit-log">
            {audit.map(a => (
              <div key={a.id} className="flex items-start justify-between gap-3 text-xs p-2 border rounded-lg">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Badge variant={a.action === 'coupon.delete' ? 'destructive' : 'default'} className="text-[10px]">
                      {a.action.replace('coupon.', '')}
                    </Badge>
                    <span className="font-mono font-semibold">{a.target?.code || '—'}</span>
                  </div>
                  <div className="text-muted-foreground mt-0.5 truncate">
                    {a.action === 'coupon.create'
                      ? `created · ${a.after?.percentOff ? a.after.percentOff + '% off' : '$' + (a.after?.amountOff || 0) + ' off'}${a.after?.maxUses ? ' · max ' + a.after.maxUses : ''}`
                      : `deleted · was ${a.before?.percentOff ? a.before.percentOff + '% off' : '$' + (a.before?.amountOff || 0) + ' off'}${a.before?.timesUsed ? ' · used ' + a.before.timesUsed + 'x' : ''}`}
                  </div>
                  <div className="text-muted-foreground/70 text-[10px]">IP {a.ip || 'unknown'}</div>
                </div>
                <div className="text-muted-foreground text-[10px] whitespace-nowrap">{fmtDate(a.at)}</div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
