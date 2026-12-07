'use client';
import {useEffect,useState,useCallback} from 'react';
import {Card} from '@/components/ui/card';
import {Button} from '@/components/ui/button';
import {Badge} from '@/components/ui/badge';
export default function SystemStatusTab(){
 const [status,setStatus]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const load=useCallback(async(signal)=>{
  setBusy(true);setError('');setStatus(null);
  try{
   const response=await fetch('/api/admin/system-status',{cache:'no-store',signal});
   if(!response.ok)throw Error('Status unavailable');
   const data=await response.json();
   if(!signal?.aborted)setStatus(data);
  }catch{if(!signal?.aborted)setError('System status unavailable. Check your administrator session and database connectivity.');}
  finally{if(!signal?.aborted)setBusy(false);}
 },[]);
 useEffect(()=>{const controller=new AbortController();load(controller.signal);return()=>controller.abort();},[load]);
 const rows=status?[
  ['Declared source SHA',status.buildSha||'Not supplied by deployment'],
  ['Compiled build ID',status.artifactBuildId||'Not available'],['Source/artifact binding',status.buildSourceBinding||'Unverified'],
  ['Runtime mode',status.environment],['Frontend',status.frontend],['Backend (local probe)',status.backend],
  ['MongoDB readiness',status.database],['Frontend process uptime',status.uptimeSeconds+' seconds'],
  ['Email configuration',status.email.configured?'Present — authorization unverified':'Missing'],
  ['Email delivery',status.email.delivery],['SMS configuration',status.sms.configured?'Present':'Missing'],
  ['SMS mode',status.sms.mode],['SMS delivery',status.sms.delivery],
  ['Release validation',status.releaseValidation]
 ]:[];
 return <div className="space-y-4"><Card className="p-5 space-y-4" data-testid="admin-system-status">
  <div className="flex items-center justify-between gap-3"><div><h2 className="font-semibold">System Status</h2><p className="text-sm text-muted-foreground">On-demand runtime snapshot. Configuration presence is not proof of delivery or release readiness.</p></div><Button disabled={busy} variant="outline" onClick={()=>load()}>Refresh</Button></div>
  {busy&&<p role="status">Checking services…</p>}
  {error&&<p role="alert" className="text-destructive">{error}</p>}
  {status&&<><p className="text-xs text-muted-foreground">Checked {new Date(status.checkedAt).toLocaleString()}</p><dl className="divide-y">{rows.map(([label,value])=><div key={label} className="flex flex-wrap justify-between gap-2 py-3"><dt>{label}</dt><dd className="break-all"><Badge variant={value==='unavailable'?'destructive':'outline'}>{value}</Badge></dd></div>)}</dl>
  <h3 className="font-medium">Current legal-policy versions</h3>{status.policies?status.policies.map(p=><div key={p.slug} className="text-sm break-all"><strong>{p.slug}:</strong> {p.version}</div>):<p>Policy versions unavailable</p>}
  <p className="text-xs text-muted-foreground">No credentials, raw logs or account records are returned. CI results and recovery logs are reviewed separately.</p></>}
 </Card><GroqUsagePanel /></div>;
}

function GroqUsagePanel(){
 const [day,setDay]=useState(()=>new Date().toISOString().slice(0,10));
 const [usage,setUsage]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setUsage(null);setError('');setBusy(true);
  if(!day){setBusy(false);return ()=>controller.abort();}
  fetch('/api/admin/ai-usage?day='+encodeURIComponent(day),{signal:controller.signal,cache:'no-store'})
   .then(r=>{if(!r.ok)throw Error('Unavailable');return r.json();})
   .then(data=>{if(!controller.signal.aborted)setUsage(data);})
   .catch(()=>{if(!controller.signal.aborted)setError('AI usage unavailable. Check your administrator session and database.');})
   .finally(()=>{if(!controller.signal.aborted)setBusy(false);});
  return ()=>controller.abort();
 },[day,refresh]);
 const rows=usage?[
 ['Provider attempts',usage.attempts],['Recorded responses',usage.responses],
 ['Input tokens',usage.promptTokens],['Output tokens',usage.completionTokens],
 ['Responses with incomplete usage',usage.unknownUsageResponses],['Unaccounted attempts',usage.unaccountedAttempts],
 ['Estimated recorded usage (USD)',usage.estimatedKnownUsageUsd==null?'Rates not configured':'$'+usage.estimatedKnownUsageUsd.toFixed(4)],
 ['Account usage records older than '+usage.retentionReview.before,usage.retentionReview.accountRows+(usage.retentionReview.hasMore?'+':'')],
 ]:[];
 return <Card className="p-5 space-y-4" data-testid="admin-groq-usage">
  <div><h2 className="font-semibold">Groq classification usage</h2><p className="text-sm text-muted-foreground">Daily UTC totals, not a provider invoice or activation control.</p></div>
  <div className="flex flex-wrap items-end gap-3"><label className="text-sm">UTC date<input type="date" aria-label="Groq usage UTC date" className="block rounded border bg-background p-2" value={day} onChange={e=>setDay(e.target.value)}/></label><Button variant="outline" disabled={busy||!day} onClick={()=>setRefresh(v=>v+1)}>Refresh usage</Button></div>
  {busy&&<p role="status">Loading AI usage…</p>}{error&&<p role="alert" className="text-destructive">{error}</p>}
  {usage&&<><dl className="divide-y">{rows.map(([label,value])=><div key={label} className="flex justify-between gap-3 py-2"><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p className="text-sm text-muted-foreground">{usage.notice} Historical account usage is flagged for review; automatic deletion is disabled.</p></>}
 </Card>;
}
