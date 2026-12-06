'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import Header from '@/components/Header';
import TradeSelection from '@/components/pro-dashboard/TradeSelection';
import {toast} from 'sonner';
export default function LeadsFilterPage(){
 const router=useRouter(),[profile,setProfile]=useState(null),[value,setValue]=useState([]),[saving,setSaving]=useState(false);
 useEffect(()=>{const p=JSON.parse(localStorage.getItem('pl_profile')||'null');if(!p?.id){router.push('/pro/login');return}fetch('/api/pros/'+encodeURIComponent(p.id)).then(async r=>{if(!r.ok)throw Error('Profile unavailable');return r.json()}).then(d=>{setProfile(d);const t=d.leadFilters?.tradeIds??[],s=d.leadFilters?.skillIds??[];return fetch('/api/trades').then(r=>r.json()).then(c=>setValue(c.filter(k=>t.includes(k.id)||k.skills.some(x=>s.includes(x.id))).map(k=>({tradeId:k.id,skillIds:k.skills.filter(x=>s.includes(x.id)).map(x=>x.id)}))))}).catch(e=>toast.error(e.message))},[router]);
 async function save(){setSaving(true);try{const r=await fetch('/api/pros/'+encodeURIComponent(profile.id),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({leadFilters:{tradeIds:value.map(q=>q.tradeId),skillIds:value.flatMap(q=>q.skillIds)}})});const d=await r.json();if(!r.ok)throw Error(d.error||'Save failed');localStorage.setItem('pl_profile',JSON.stringify(d.pro));toast.success('Lead filters saved');router.push('/pro/dashboard?tab=leads')}catch(e){toast.error(e.message)}finally{setSaving(false)}}
 return <><Header/><main className="max-w-3xl mx-auto p-4 space-y-4"><h1 className="text-2xl font-bold">Lead Filters</h1><p>Filter marketplace results only. These settings do not change qualifications or authorize spending. Clear selections to show all leads.</p><TradeSelection value={value} onChange={setValue}/><button className="btn-primary p-2 rounded" disabled={!profile||saving} onClick={save} data-testid="save-filter-btn">Save filter</button><button className="ml-3 underline" onClick={()=>setValue([])}>Clear filters</button></main></>
}
