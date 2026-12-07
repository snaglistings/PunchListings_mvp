'use client';
import {useEffect,useState} from 'react';
import TradeSelection from './TradeSelection';
import {toast} from 'sonner';
export default function AutoMatchSettings({profile,analytics,onSaved}){
 const [enabled,setEnabled]=useState(false),[radius,setRadius]=useState('10'),[max,setMax]=useState('5'),[selections,setSelections]=useState([]),[saving,setSaving]=useState(false);
 useEffect(()=>{const a=profile?.autoMatch??{};setEnabled(a.enabled===true);setRadius(String(a.radiusMiles??10));setMax(String(a.maxCreditCost??5));setSelections(a.selections??[])},[profile]);
 async function save(){
  setSaving(true);try{const r=await fetch('/api/pros/'+encodeURIComponent(profile.id),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({autoMatch:{enabled,radiusMiles:Number(radius),maxCreditCost:Number(max),selections}})});const d=await r.json();if(!r.ok)throw Error(d.error||'Save failed');localStorage.setItem('pl_profile',JSON.stringify(d.pro));toast.success('Matching preferences saved');onSaved?.()}catch(e){toast.error(e.message)}finally{setSaving(false)}
 }
 return <section className="border rounded-xl p-5 space-y-3" data-testid="automatch-card"><h3 className="font-semibold">Automatic Matching</h3><p className="text-sm">Only explicitly selected, qualified Trades and Skills can authorize automatic lead purchases.</p>
 {profile?.legacyMatchingReview&&<p role="alert">Your previous settings are retained. Confirm your Trades &amp; Skills and explicit matching selections before automatic purchases resume.</p>}
 <label className="flex gap-2"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)} data-testid="automatch-toggle"/>Enable automatic purchases</label>
 <div className="grid sm:grid-cols-2 gap-3"><label>Radius (miles)<input className="block border rounded p-2 w-full" type="number" min="1" value={radius} onChange={e=>setRadius(e.target.value)} data-testid="automatch-radius"/></label><label>Maximum credits per lead<input className="block border rounded p-2 w-full" type="number" min="1" step="1" value={max} onChange={e=>setMax(e.target.value)} data-testid="automatch-maxcost"/></label></div>
 <TradeSelection value={selections} onChange={setSelections} allowed={profile?.qualifications??[]}/>
 <button className="btn-primary rounded p-2" disabled={saving||profile?.taxonomyVersion!==1} onClick={save} data-testid="automatch-save">Save matching preferences</button>
 {profile?.taxonomyVersion!==1&&<p className="text-sm">Save your Trades &amp; Skills first.</p>}
 </section>
}
