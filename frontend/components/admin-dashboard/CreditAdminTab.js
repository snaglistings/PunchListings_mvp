'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Loader2, Search, Plus, Minus, RefreshCw, CreditCard, History } from 'lucide-react';

export default function CreditAdminTab({ adminId }) {
  const [pros, setPros] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedPro, setSelectedPro] = useState(null);
  const [txns, setTxns] = useState([]);
  const [txnLoading, setTxnLoading] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [type, setType] = useState('admin_grant');
  const [saving, setSaving] = useState(false);
  const pendingOperation=useRef(null);
  const submitting=useRef(false);

  const loadPros = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/users?role=pro', { headers: { 'x-actor-id': adminId } });
      const data = await res.json();
      setPros(Array.isArray(data) ? data : []);
    } catch { toast.error('Failed to load pros'); }
    finally { setLoading(false); }
  }, [adminId]);

  useEffect(() => { loadPros(); }, [loadPros]);

  const loadTxns = async (proId) => {
    setTxnLoading(true);
    try {
      const res = await fetch(`/api/admin/credits?proId=${proId}`, { headers: { 'x-actor-id': adminId } });
      const data = await res.json();
      setTxns(Array.isArray(data) ? data : []);
    } finally { setTxnLoading(false); }
  };

  const selectPro = async (pro) => {
    setSelectedPro(pro);
    setAmount(''); setReason('');
    await loadTxns(pro.id);
  };

  const grant = async () => {
    if (!selectedPro) { toast.error('Select a pro first'); return; }
    if(submitting.current)return;
    const n=Number(amount);
    if(!Number.isSafeInteger(n)||!n||!/^[-+]?\d+$/.test(amount.trim())){toast.error('Enter a non-zero whole number');return;}
    const payload={proId:selectedPro.id,amount:n,reason,type};
    const fingerprint=JSON.stringify(payload),storageKey='punch-credit-adjustment:'+adminId;
    let prior;try{prior=JSON.parse(sessionStorage.getItem(storageKey)||'null');}catch{prior=pendingOperation.current;}
    if(prior&&prior.fingerprint!==fingerprint){toast.error('An earlier adjustment needs reconciliation. Retry its original values before starting another.');return;}
    const operation=prior||{fingerprint,operationId:crypto.randomUUID()};
    pendingOperation.current=operation;try{sessionStorage.setItem(storageKey,JSON.stringify(operation));}catch{}
    submitting.current=true;setSaving(true);
    try {
      const res = await fetch('/api/admin/credits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-actor-id': adminId },
        body: JSON.stringify({...payload,operationId:operation.operationId}),
      });
      const data = await res.json();
      if (!res.ok) { if(res.status===400||res.status===404||data.terminal===true){pendingOperation.current=null;try{sessionStorage.removeItem(storageKey);}catch{}} toast.error(data.error || 'Retry the same adjustment'); return; }
      pendingOperation.current=null;try{sessionStorage.removeItem(storageKey);}catch{}
      toast.success(`Credits adjusted. New balance: ${data.balance}`);
      setAmount(''); setReason('');
      await loadTxns(selectedPro.id);
      // Update local pros list balance
      setPros(ps => ps.map(p => p.id === selectedPro.id ? { ...p, credits: data.balance } : p));
      setSelectedPro(sp => sp ? { ...sp, credits: data.balance } : null);
    } catch {toast.error('Adjustment outcome unavailable. Retry the same values.');} finally { submitting.current=false;setSaving(false); }
  };

  const filtered = pros.filter(p => !search || p.name?.toLowerCase().includes(search.toLowerCase()) || p.email?.toLowerCase().includes(search.toLowerCase()));

  const TXN_COLOR = {
    purchase: 'text-green-600', admin_grant: 'text-blue-600', admin_deduct: 'text-red-500',
    reveal: 'text-amber-600', refund: 'text-green-500', auto_reveal: 'text-purple-600',
    auto_recharge: 'text-teal-600', referral_bonus: 'text-indigo-600',
  };

  return (
    <div className="grid md:grid-cols-2 gap-4" data-testid="admin-credits-tab">
      {/* Pro list */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input className="pl-8 h-8 text-sm" placeholder="Search pros…" value={search} onChange={e => setSearch(e.target.value)} data-testid="credit-admin-search" />
          </div>
          <Button variant="outline" size="sm" onClick={loadPros} disabled={loading}><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /></Button>
        </div>

        <Card className="card-soft divide-y max-h-80 overflow-y-auto">
          {filtered.map(p => (
            <button key={p.id} onClick={() => selectPro(p)} className={`w-full flex items-center justify-between px-4 py-2.5 text-left hover:bg-muted/40 transition-colors ${selectedPro?.id === p.id ? 'bg-primary/5 border-l-2 border-primary' : ''}`} data-testid={`credit-pro-row-${p.id}`}>
              <div>
                <div className="text-sm font-medium">{p.name}</div>
                <div className="text-xs text-muted-foreground">{p.email}</div>
              </div>
              <Badge variant="outline" className="text-xs"><CreditCard className="h-2.5 w-2.5 mr-1" />{p.credits ?? '?'}</Badge>
            </button>
          ))}
          {filtered.length === 0 && <div className="p-6 text-center text-sm text-muted-foreground">No pros found</div>}
        </Card>

        {/* Adjustment form */}
        {selectedPro && (
          <Card className="p-4 card-soft space-y-3">
            <div className="font-semibold text-sm flex items-center gap-2">
              Adjust: {selectedPro.name}
              <Badge>{selectedPro.credits ?? 0} credits</Badge>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">Amount (+/-)</Label>
                <Input type="number" placeholder="e.g. 10 or -5" value={amount} onChange={e => setAmount(e.target.value)} data-testid="credit-amount-input" />
              </div>
              <div>
                <Label className="text-xs">Type</Label>
                <Select value={type} onValueChange={setType}>
                  <SelectTrigger className="h-9 text-sm" data-testid="credit-type-select"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin_grant">Grant</SelectItem>
                    <SelectItem value="admin_deduct">Deduct</SelectItem>
                    <SelectItem value="refund">Refund</SelectItem>
                    <SelectItem value="promo">Promo</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div><Label className="text-xs">Reason (optional)</Label><Input placeholder="e.g. Promo credit, dispute refund…" value={reason} onChange={e => setReason(e.target.value)} data-testid="credit-reason-input" /></div>
            <div className="flex gap-2">
              <Button size="sm" className="btn-primary flex-1" onClick={grant} disabled={saving} data-testid="credit-apply-btn">
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
                {parseInt(amount) < 0 ? <Minus className="h-3.5 w-3.5 mr-1" /> : <Plus className="h-3.5 w-3.5 mr-1" />}
                Apply
              </Button>
            </div>
          </Card>
        )}
      </div>

      {/* Transaction history */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <History className="h-4 w-4 text-muted-foreground" />
          <span className="font-semibold text-sm">{selectedPro ? `${selectedPro.name}'s history` : 'Select a pro to view history'}</span>
        </div>
        <Card className="card-soft divide-y max-h-[480px] overflow-y-auto" data-testid="credit-txn-list">
          {txnLoading && <div className="p-6 text-center"><Loader2 className="h-4 w-4 animate-spin mx-auto" /></div>}
          {!txnLoading && txns.length === 0 && selectedPro && <div className="p-6 text-center text-sm text-muted-foreground">No transactions</div>}
          {txns.map(t => (
            <div key={t.id} className="flex items-center justify-between px-4 py-2.5 text-sm" data-testid={`txn-row-${t.id}`}>
              <div>
                <div className={`font-mono font-semibold ${TXN_COLOR[t.type] || 'text-foreground'}`}>{t.amount > 0 ? '+' : ''}{t.amount}</div>
                <div className="text-xs text-muted-foreground capitalize">{t.type?.replace(/_/g, ' ')} · {t.reason || ''}</div>
              </div>
              <div className="text-right">
                {t.cost > 0 && <div className="text-xs text-muted-foreground">${t.cost}</div>}
                <div className="text-xs text-muted-foreground">{t.createdAt ? new Date(t.createdAt).toLocaleDateString() : ''}</div>
              </div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
