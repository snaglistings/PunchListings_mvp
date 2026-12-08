'use client';
import {useEffect,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Card} from '@/components/ui/card';
import {toast} from 'sonner';
import {downloadDocPdf} from '@/lib/pdf';
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(Number(n)||0);
export default function ClientDocuments({kind}){
 const [docs,setDocs]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notes,setNotes]=useState({});
 async function load(signal){
  setLoading(true);setError('');
  try{
   const r=await fetch('/api/client/documents',{cache:'no-store',signal});
   if(!r.ok)throw Error(r.status===401?'Sign in to view your documents.':'Could not load documents.');
   const data=await r.json();if(!signal?.aborted)setDocs(Array.isArray(data[kind])?data[kind]:[]);
  }catch(e){if(!signal?.aborted)setError(e.message);}
  finally{if(!signal?.aborted)setLoading(false);}
 }
 useEffect(()=>{const c=new AbortController();load(c.signal);return()=>c.abort();},[kind]);
 async function review(doc,action){
  if(busy)return;
    if(action==='approve'&&!window.confirm('Approve this document as displayed? This does not make a payment.'))return;
    if(action==='decline'&&!window.confirm('Decline this estimate? This decision is final.'))return;
  setBusy(true);
  try{
    const r=await fetch('/api/client/documents',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,id:doc.id,action,note:action==='modify'?notes[doc.id]||'':'',revision:doc.updatedAt||''})});
   const data=await r.json();if(!r.ok)throw Error(data.error||'Review failed');
    toast.success(action==='approve'?'Document approved':action==='decline'?'Estimate declined':'Modification requested');
   if(!data.notified)toast.warning('Review saved, but professional notification could not be confirmed.');
   await load();
  }catch(e){toast.error(e.message||'Could not complete review');}
  finally{setBusy(false);}
 }
 return <div className="space-y-3">
  <div className="flex justify-between items-center"><h2 className="text-xl font-semibold">{kind==='quotes'?'Estimates':'Invoices'}</h2><Button variant="outline" disabled={loading||busy} onClick={()=>load()}>Refresh</Button></div>
  {loading&&<p>Loading documents…</p>}
  {error&&<p role="alert">{error} <Button onClick={()=>load()}>Retry</Button></p>}
  {!loading&&!error&&!docs.length&&<p>No received documents yet.</p>}
  {docs.map(doc=><Card key={doc.id} className="p-4 space-y-3">
   <div className="flex flex-wrap justify-between gap-2"><strong>{doc.businessName} · #{doc.id.slice(0,8)}</strong><span>{doc.status} · {doc.reviewStatus||''} · {money(doc.total)}</span></div>
   <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className="text-left">Item</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>{doc.lineItems.map((item,i)=><tr key={i}><td>{item.desc}</td><td className="text-center">{item.qty}</td><td className="text-center">{money(item.unitPrice)}</td><td className="text-center">{money(item.qty*item.unitPrice)}</td></tr>)}</tbody></table></div>
   <p>Subtotal {money(doc.subtotal)} · Markup {money(doc.markupAmt)} · Tax {money(doc.taxAmt)} · Total {money(doc.total)}</p>
   {kind==='invoices'&&<p>Payment status: {doc.status}</p>}
   {doc.notes&&<p className="whitespace-pre-wrap">{doc.notes}</p>}
   <Button variant="outline" onClick={()=>downloadDocPdf({kind:kind==='quotes'?'estimate':'invoice',doc,pro:{businessName:doc.businessName}})}>Download PDF</Button>
    {doc.canReview&&<div className="space-y-2"><label className="block text-sm">Requested modifications<textarea className="block w-full border rounded p-2" maxLength={2000} value={notes[doc.id]||''} onChange={e=>setNotes(old=>({...old,[doc.id]:e.target.value}))}/></label><div className="flex flex-wrap gap-2"><Button disabled={busy||!notes[doc.id]?.trim()} variant="outline" onClick={()=>review(doc,'modify')}>Request modification</Button><Button disabled={busy} onClick={()=>review(doc,'approve')}>Approve</Button>{kind==='quotes'&&<Button disabled={busy} variant="outline" onClick={()=>review(doc,'decline')}>Decline estimate</Button>}</div></div>}
   <details><summary>Revision and review history</summary>{doc.history.map((h,i)=><p key={i} className="text-sm">{new Date(h.at).toLocaleString()} · {h.type.replaceAll('_',' ')} · {h.actorRole} {h.note||''} {Array.isArray(h.fields)?h.fields.join(', '):''}</p>)}</details>
  </Card>)}
 </div>;
}
