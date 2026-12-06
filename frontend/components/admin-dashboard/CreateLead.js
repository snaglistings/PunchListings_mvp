'use client';
import {useEffect,useState} from 'react';
import {toast} from 'sonner';
const initial={tradeId:'',requiredSkillIds:[],name:'',email:'',phone:'',address:'',zip:'',details:'',budget:'',preferredDate:'',timing:'Flexible',creditCost:'',clientId:''};
export default function CreateLead({onCreated}){
 const [catalog,setCatalog]=useState([]),[form,setForm]=useState(initial),[saving,setSaving]=useState(false),[error,setError]=useState('');
 useEffect(()=>{fetch('/api/trades').then(async r=>{if(!r.ok)throw Error('Catalog unavailable');return r.json()}).then(setCatalog).catch(e=>setError(e.message))},[]);
 const trade=catalog.find(t=>t.id===form.tradeId);
 async function save(e){
  e.preventDefault();setSaving(true);setError('');
  try{const res=await fetch('/api/leads',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...form,creditCost:Number(form.creditCost),clientId:form.clientId||null})});const d=await res.json();if(!res.ok)throw Error(d.error||'Creation failed');toast.success('Lead draft created');setForm(initial);onCreated?.(d.lead)}catch(e){setError(e.message)}finally{setSaving(false)}
 }
 return <form onSubmit={save} className="border rounded-xl p-4 space-y-3 mb-4" data-testid="admin-create-lead"><h3 className="font-semibold">Create lead draft</h3><p className="text-sm text-muted-foreground">No matching, notification or charge occurs while a lead is a draft. Publication requires independently verified customer consent and contact evidence.</p>
 <label className="block">Trade<select required className="block w-full border p-2 rounded" value={form.tradeId} onChange={e=>setForm({...form,tradeId:e.target.value,requiredSkillIds:[]})}><option value="">Choose Trade</option>{catalog.map(t=><option key={t.id} value={t.id}>{t.industryName} · {t.name}</option>)}</select></label>
 {trade&&<fieldset><legend>Required Skills</legend><div className="grid sm:grid-cols-2 gap-2">{trade.skills.map(s=><label key={s.id} className="flex gap-2"><input type="checkbox" checked={form.requiredSkillIds.includes(s.id)} onChange={e=>setForm({...form,requiredSkillIds:e.target.checked?[...form.requiredSkillIds,s.id]:form.requiredSkillIds.filter(x=>x!==s.id)})}/>{s.name}</label>)}</div></fieldset>}
 <div className="grid sm:grid-cols-2 gap-3">{[['name','Customer name','text',true],['email','Customer email','email',true],['phone','Customer phone','tel',true],['clientId','Existing customer account ID (optional)','text',false],['address','Project address','text',false],['zip','ZIP','text',true],['budget','Project budget','text',false],['preferredDate','Preferred date','date',false],['timing','Timing','text',false],['creditCost','Final lead credit cost','number',true]].map(([key,label,type,required])=><label key={key}>{label}<input className="block border rounded p-2 w-full" type={type} required={required} min={key==='creditCost'?1:undefined} step={key==='creditCost'?1:undefined} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}</div>
 <label className="block">Project description<textarea required className="block w-full border rounded p-2" rows={3} value={form.details} onChange={e=>setForm({...form,details:e.target.value})}/></label>
 {error&&<p role="alert">{error}</p>}<button type="submit" className="btn-primary rounded p-2" disabled={saving}>Save lead draft</button></form>
}
