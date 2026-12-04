/**
 * Public, read-only share viewer for invoices & estimates.
 *
 * Route: /share/[kind]/[id]   where kind ∈ {'invoice','estimate'}
 *
 * Authenticated participant access; document UUID alone is not authorization.
 */
'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, Download, FileText, Receipt, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { downloadDocPdf } from '@/lib/pdf';

export default function SharePage() {
  const params = useParams();
  const router = useRouter();
  const kindParam = params?.kind;
  const id = params?.id;
  const kind = kindParam === 'invoice' ? 'invoice' : 'estimate';

  const [doc, setDoc] = useState(null);
  const [pro, setPro] = useState(null);
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const url = kind === 'invoice' ? `/api/invoices/${id}` : `/api/quotes/${id}`;
      const token=new URLSearchParams(window.location.hash.slice(1)).get('token');
      const r = token?await fetch('/api/shared-documents',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:kind==='invoice'?'invoices':'quotes',id,token}),cache:'no-store'}):await fetch(url,{cache:'no-store'});
      if (!r.ok) { setDoc(null); return; }
      const d = await r.json();
      setDoc(d);
      if(d.businessName)setPro({businessName:d.businessName});
      if (d?.proId) {
        const rp = await fetch(`/api/pros/${d.proId}`);
        if (rp.ok) setPro(await rp.json().then(x => x.pro || x));
      }
    } catch {setDoc(null);} finally { setLoading(false); }
  }, [kind, id]);

  useEffect(() => { load(); }, [load]);

  const accept = async () => {
    setAccepting(true);
    try {
      const url = kind === 'invoice' ? `/api/invoices/${id}/accept` : `/api/quotes/${id}/accept`;
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision:doc?.updatedAt || '' }),
      });
      if (r.ok) { toast.success('Document accepted'); load(); }
      else toast.error('Could not accept');
    } catch {toast.error('Could not reach server; refresh before retrying');} finally { setAccepting(false); }
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );

  if (!doc) return (
    <div className="min-h-screen flex items-center justify-center p-8 text-center">
      <Card className="p-8">
        <p className="font-semibold">{kind === 'invoice' ? 'Invoice' : 'Estimate'} not found</p>
        <p className="text-sm text-muted-foreground mt-1">Sign in with the account associated with this document, or ask the professional to verify delivery.</p>
        <Button className="mt-3" onClick={()=>router.push('/login')}>Sign in</Button>
      </Card>
    </div>
  );

  const idShort = String(doc.id).slice(0, 8).toUpperCase();
  const isInv = kind === 'invoice';
  const Icon = isInv ? Receipt : FileText;
  const title = isInv ? 'Invoice' : 'Estimate';
  const status = doc.status || 'pending';
  const isAccepted = !!doc.acceptedAt;

  return (
    <div className="min-h-screen bg-muted/30 py-10">
      <div className="max-w-2xl mx-auto px-4">
        <Card className="p-6 sm:p-8 card-soft" data-testid={`share-${kind}-card`}>
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <Icon className="h-6 w-6 text-primary" />
              <div>
                <div className="font-bold text-xl">{title} #{idShort}</div>
                <div className="text-xs text-muted-foreground">{new Date(doc.createdAt).toLocaleDateString()}</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={isAccepted ? 'default' : 'secondary'} className={isAccepted ? 'bg-emerald-600 text-white' : ''}>
                {isAccepted ? 'Accepted' : status}
              </Badge>
            </div>
          </div>

          {pro && (
            <div className="mb-6 text-sm">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">From</div>
              <div className="font-semibold">{pro.businessName || 'Pro'}</div>
              {(pro.firstName || pro.lastName) && <div>{[pro.firstName, pro.lastName].filter(Boolean).join(' ')}</div>}
              {pro.email && <div className="text-muted-foreground">{pro.email}</div>}
              {pro.phone && <div className="text-muted-foreground">{pro.phone}</div>}
            </div>
          )}

          <div className="mb-6 text-sm">
            <div className="text-xs uppercase tracking-wide text-muted-foreground">Billed to</div>
            <div className="font-semibold">{doc.clientName || '—'}</div>
          </div>

          <div className="border rounded-xl overflow-hidden mb-6">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr><th className="text-left p-3">Description</th><th className="text-right p-3 w-16">Qty</th><th className="text-right p-3 w-24">Unit</th><th className="text-right p-3 w-24">Amount</th></tr>
              </thead>
              <tbody>
                {(doc.lineItems || []).map((li, i) => {
                  const amt = Number(li.qty || 0) * Number(li.unitPrice || 0);
                  return (
                    <tr key={i} className="border-t">
                      <td className="p-3">{li.desc || '—'}</td>
                      <td className="p-3 text-right">{li.qty}</td>
                      <td className="p-3 text-right">${Number(li.unitPrice).toFixed(2)}</td>
                      <td className="p-3 text-right">${amt.toFixed(2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="space-y-1 text-sm max-w-sm ml-auto">
            <div className="flex justify-between"><span>Subtotal</span><span>${Number(doc.subtotal || 0).toFixed(2)}</span></div>
            <div className="flex justify-between text-muted-foreground"><span>Markup ({doc.markup || 0}%)</span><span>${Number(doc.markupAmt || 0).toFixed(2)}</span></div>
            <div className="flex justify-between text-muted-foreground"><span>Tax ({doc.tax || 0}%)</span><span>${Number(doc.taxAmt || 0).toFixed(2)}</span></div>
            <div className="flex justify-between font-bold text-lg border-t pt-2"><span>Total</span><span>${Number(doc.total || 0).toFixed(2)}</span></div>
          </div>

          {doc.notes && (
            <div className="mt-6 p-3 bg-muted/40 rounded-lg text-sm">
              <div className="text-xs uppercase tracking-wide text-muted-foreground mb-1">Notes</div>
              <p className="whitespace-pre-wrap">{doc.notes}</p>
            </div>
          )}

          <div className="mt-8 flex flex-wrap gap-2 justify-end">
            <Button variant="outline" onClick={() => downloadDocPdf({ kind, doc, pro })}
              data-testid={`share-${kind}-pdf`}>
              <Download className="h-4 w-4 mr-1.5" />Download PDF
            </Button>
            {!isAccepted && doc.canReview!==false && (
              <Button className="btn-primary" onClick={accept} disabled={accepting}
                data-testid={`share-${kind}-accept`}>
                {accepting ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <CheckCircle2 className="h-4 w-4 mr-1.5" />}
                Accept {title.toLowerCase()}
              </Button>
            )}
          </div>

          {isAccepted && (
            <div className="mt-4 p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 rounded-lg text-sm text-emerald-700 dark:text-emerald-400" data-testid={`share-${kind}-accepted-banner`}>
              ✓ Accepted by {doc.acceptedBy || doc.clientName} on {new Date(doc.acceptedAt).toLocaleDateString()}
            </div>
          )}
        </Card>

        <p className="text-center text-xs text-muted-foreground mt-6">
          Sent securely via <span className="font-semibold">Punchlistings</span>
        </p>
      </div>
    </div>
  );
}
