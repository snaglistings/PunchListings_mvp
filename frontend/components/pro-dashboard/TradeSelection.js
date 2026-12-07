'use client';
import {useEffect,useState} from 'react';
// One catalog picker shared by qualification, matching and lead filter screens.
export default function TradeSelection({value=[],onChange,allowed,readOnly=false}){
 const [catalog,setCatalog]=useState(null),[error,setError]=useState('');
 useEffect(()=>{let alive=true;fetch('/api/trades').then(async r=>{if(!r.ok)throw Error('Catalog unavailable');return r.json()}).then(d=>{if(alive)setCatalog(d)}).catch(e=>{if(alive)setError(e.message)});return()=>{alive=false}},[]);
 if(error)return <p role="alert">{error}</p>;
 if(!catalog)return <p>Loading Trades &amp; Skills…</p>;
 const change=(tradeId,skillId)=>{
  const selected=value.find(q=>q.tradeId===tradeId);
  if(!skillId){onChange(selected?value.filter(q=>q.tradeId!==tradeId):[...value,{tradeId,skillIds:[]}]);return}
  const skills=selected?.skillIds??[];
  onChange([...value.filter(q=>q.tradeId!==tradeId),{tradeId,skillIds:skills.includes(skillId)?skills.filter(x=>x!==skillId):[...skills,skillId]}]);
 };
 return <div className="space-y-2" data-testid="trade-selection">
 {catalog.filter(t=>(!allowed||allowed.some(q=>q.tradeId===t.id))&&(!readOnly||value.some(q=>q.tradeId===t.id))).map(t=>{
  const selected=value.find(q=>q.tradeId===t.id),restriction=allowed?.find(q=>q.tradeId===t.id);
  return <fieldset key={t.id} className="rounded border p-3"><label className="flex gap-2 items-center"><input type="checkbox" checked={!!selected} disabled={readOnly} onChange={()=>change(t.id)} data-testid={'trade-'+t.id}/><strong>{t.name}</strong><span className="text-xs text-muted-foreground">{t.industryName}</span></label>
   {selected&&<div className="ml-6 mt-2 grid gap-1 sm:grid-cols-2">{t.skills.filter(s=>(!restriction||restriction.skillIds.includes(s.id))&&(!readOnly||selected.skillIds.includes(s.id))).map(s=><label key={s.id} className="flex gap-2 items-center text-sm"><input type="checkbox" checked={selected.skillIds.includes(s.id)} disabled={readOnly} onChange={()=>change(t.id,s.id)} data-testid={'skill-'+s.id}/>{s.name}</label>)}</div>}
  </fieldset>
 })}
 {value.some(q=>!catalog.some(t=>t.id===q.tradeId)||q.skillIds.some(s=>!catalog.find(t=>t.id===q.tradeId)?.skills.some(k=>k.id===s)))&&<p role="alert">Some retained selections are inactive or unresolved. Review them before saving.</p>}
 </div>
}
