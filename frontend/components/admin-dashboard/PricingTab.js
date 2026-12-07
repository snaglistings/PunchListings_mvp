'use client';

import { useEffect, useState, useCallback } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { TrendingUp, TrendingDown, Minus, RefreshCw, Pencil, Trash2, DollarSign } from 'lucide-react';
import { toast } from 'sonner';

/**
 * PricingTab — risk-based pricing matrix + admin overrides per (service, zip).
 */
export default function PricingTab({ adminId }) {
  const [data, setData] = useState({ zips: [], matrix: [], overrides: [] });
  const [loading, setLoading] = useState(false);
  const [catalog,setCatalog]=useState([]),[skillForm,setSkillForm]=useState({tradeId:'',skillId:'',zip:'',creditCost:''});
  useEffect(()=>{fetch('/api/trades').then(r=>r.json()).then(setCatalog).catch(()=>{})},[]);
  async function saveSkill(){const r=await fetch('/api/admin/pricing',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...skillForm,zip:skillForm.zip||null,creditCost:Number(skillForm.creditCost)})});const d=await r.json();if(!r.ok){toast.error(d.error);return}toast.success('Skill price saved');load()}

  const [editing, setEditing] = useState(null); // {serviceSlug, zip, current}
  const [form, setForm] = useState({ creditCost: '', note: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/admin/pricing', { headers: adminId ? { 'x-actor-id': adminId } : undefined });
      const d = await r.json();
      if (!r.ok) { toast.error(d.error || 'Failed'); return; }
      setData(d);
    } finally { setLoading(false); }
  }, [adminId]);

  useEffect(() => { load(); }, [load]);

  const openEdit = (serviceSlug, zip, cell) => {
    setEditing({ serviceSlug, zip, cell });
    setForm({ creditCost: String(cell?.adjustedCost ?? cell?.baseCost ?? 5), note: '' });
  };

  const save = async () => {
    const credits = parseInt(form.creditCost, 10);
    if (!credits || credits < 1) { toast.error('Credit cost must be at least 1'); return; }
    const r = await fetch('/api/admin/pricing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(adminId ? { 'x-actor-id': adminId } : {}) },
      body: JSON.stringify({
        serviceSlug: editing.serviceSlug,
        zip: editing.zip || null,
        creditCost: credits,
        note: form.note,
      }),
    });
    const d = await r.json();
    if (!r.ok) { toast.error(d.error || 'Save failed'); return; }
    toast.success(d.updated ? 'Override updated' : 'Override created');
    setEditing(null);
    load();
  };

  const clear = async (serviceSlug, zip) => {
    if (!confirm('Remove this price override and revert to configured Trade price?')) return;
    const r = await fetch('/api/admin/pricing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(adminId ? { 'x-actor-id': adminId } : {}) },
      body: JSON.stringify({ serviceSlug, zip, remove: true }),
    });
    if (!r.ok) { toast.error('Remove failed'); return; }
    toast.success('Override removed');
    load();
  };

  const renderCell = (cell, serviceSlug) => {
    const diff = cell.adjustedCost - cell.baseCost;
    const tone = diff > 0 ? 'text-rose-700 bg-rose-50 border-rose-200 dark:bg-rose-950/30'
               : diff < 0 ? 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/30'
               : 'text-muted-foreground border-border';
    const Icon = diff > 0 ? TrendingUp : diff < 0 ? TrendingDown : Minus;
    return (
      <div className={`p-2 rounded-lg border min-w-[110px] ${tone}`} data-testid={`pricing-cell-${serviceSlug}-${cell.zip || 'global'}`}>
        <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide">
          <Icon className="h-3 w-3" />
          {cell.override ? 'Override' : diff > 0 ? '+' + diff : diff < 0 ? diff : 'base'}
        </div>
        <div className="text-lg font-bold leading-tight">{cell.adjustedCost} <span className="text-[10px] font-normal opacity-70">cr</span></div>
        <div className="text-[10px] opacity-70 truncate" title={cell.reason}>{cell.reason}</div><div className="text-xs">Risk recommendation: {cell.recommendedCost ?? cell.adjustedCost} cr</div>
        <div className="flex gap-1 mt-1">
          <Button
            size="icon"
            variant="ghost"
            className="h-5 w-5"
            onClick={() => openEdit(serviceSlug, cell.zip, cell)}
            data-testid={`pricing-edit-${serviceSlug}-${cell.zip || 'global'}`}
            title="Set manual override"
          >
            <Pencil className="h-3 w-3" />
          </Button>
          {cell.override && (
            <Button
              size="icon"
              variant="ghost"
              className="h-5 w-5"
              onClick={() => clear(serviceSlug, cell.zip)}
              data-testid={`pricing-clear-${serviceSlug}-${cell.zip || 'global'}`}
              title="Remove override"
            >
              <Trash2 className="h-3 w-3" />
            </Button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4" data-testid="pricing-tab">
      <Card className="p-4 space-y-2"><h3 className="font-semibold">Skill price override</h3>
      <div className="grid sm:grid-cols-4 gap-2"><select className="border rounded p-2" value={skillForm.tradeId} onChange={e=>setSkillForm({...skillForm,tradeId:e.target.value,skillId:''})}><option value="">Select Trade</option>{catalog.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>
      <select className="border rounded p-2" value={skillForm.skillId} onChange={e=>setSkillForm({...skillForm,skillId:e.target.value})}><option value="">Select Skill</option>{catalog.find(t=>t.id===skillForm.tradeId)?.skills.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select><Input placeholder="ZIP (optional)" value={skillForm.zip} onChange={e=>setSkillForm({...skillForm,zip:e.target.value})}/><Input type="number" min="1" step="1" placeholder="Credits" value={skillForm.creditCost} onChange={e=>setSkillForm({...skillForm,creditCost:e.target.value})}/></div><Button disabled={!skillForm.tradeId||!skillForm.skillId||!Number.isSafeInteger(Number(skillForm.creditCost))||Number(skillForm.creditCost)<1} onClick={saveSkill}>Save Skill price</Button>
      <div className="text-sm">{data.overrides.filter(o=>o.skillId).map(o=><div key={o.id}>{catalog.find(t=>t.id===o.tradeId)?.skills.find(s=>s.id===o.skillId)?.name??o.skillId} · {o.zip??'Global'} · {o.creditCost} credits</div>)}</div></Card>
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-semibold flex items-center gap-2">
            <DollarSign className="h-4 w-4" />Trade & Skill Pricing
          </h3>
          <p className="text-xs text-muted-foreground">
            Administrator prices control lead cost. Risk-adjusted prices are recommendations only.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={load} disabled={loading} data-testid="pricing-refresh">
          <RefreshCw className={`h-4 w-4 mr-1 ${loading ? 'animate-spin' : ''}`} />Refresh
        </Button>
      </div>

      {/* Legend */}
      <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded bg-rose-50 border border-rose-200" /> Above base (high refund risk)
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded bg-emerald-50 border border-emerald-200" /> Below base (good conversion / high demand)
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded border" /> At base
        </span>
        <Badge variant="outline" className="text-[10px]">{data.overrides?.length || 0} active override(s)</Badge>
      </div>

      {/* Matrix */}
      <Card className="p-4 card-soft overflow-auto">
        {data.matrix.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">No services configured yet.</div>
        ) : (
          <table className="w-full text-xs border-separate border-spacing-1">
            <thead>
              <tr>
                <th className="text-left sticky left-0 bg-background p-2 z-10">Service</th>
                <th className="p-2 text-left">Global</th>
                {data.zips.map(z => (
                  <th key={z} className="p-2 text-left whitespace-nowrap">ZIP {z}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.matrix.map(row => (
                <tr key={row.serviceSlug}>
                  <td className="sticky left-0 bg-background font-medium p-2 z-10">
                    <div className="flex flex-col">
                      <span>{row.serviceName}</span>
                      <span className="text-[10px] text-muted-foreground">base {row.baseCost} cr</span>
                    </div>
                  </td>
                  {row.cells.map(cell => (
                    <td key={`${row.serviceSlug}_${cell.zip || 'global'}`} className="align-top">
                      {renderCell(cell, row.serviceSlug)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {/* Edit Dialog */}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent data-testid="pricing-edit-dialog">
          <DialogHeader>
            <DialogTitle>Override price</DialogTitle>
            <DialogDescription>
              {editing?.serviceSlug || '(any service)'} · {editing?.zip ? `ZIP ${editing.zip}` : 'global'}
              <br />
              Auto-computed cost: <span className="font-semibold">{editing?.cell?.adjustedCost ?? '—'} credits</span>{' '}
              · base: {editing?.cell?.baseCost ?? '—'} credits
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label>Manual credit cost</Label>
              <Input
                type="number"
                min="1"
                value={form.creditCost}
                onChange={e => setForm(f => ({ ...f, creditCost: e.target.value }))}
                data-testid="pricing-override-cost"
              />
            </div>
            <div>
              <Label>Reason / note (optional)</Label>
              <Input
                placeholder="e.g. spring promo, market spike, etc."
                value={form.note}
                onChange={e => setForm(f => ({ ...f, note: e.target.value }))}
                data-testid="pricing-override-note"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={save} className="btn-primary" data-testid="pricing-override-save">Save override</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
