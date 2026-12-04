'use client';
import {useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
export function PolicyChecks({policies,agreements,onChange,disabled=false}){
 return <div className="space-y-3" data-testid="policy-checks">
 {policies.map(p=><div key={p.slug} className="border rounded-lg p-3 space-y-2">
 <details><summary className="font-semibold cursor-pointer">{p.title}</summary><div className="whitespace-pre-wrap text-sm max-h-64 overflow-auto mt-2">{p.content}</div></details>
 <a className="underline text-xs" href={'/'+p.slug} target="_blank" rel="noopener noreferrer">Read full policy</a>
 <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={agreements[p.slug]===p.version} disabled={disabled} onChange={e=>onChange({...agreements,[p.slug]:e.target.checked?p.version:undefined})}/><span>{p.slug==='privacy'?'I acknowledge and accept the Privacy Policy':'I agree to the '+p.title}</span></label>
 </div>)}
 </div>;
}
export default function PolicyGate({children}){
 const path=usePathname(),publicPolicy=['/terms','/privacy','/guidelines','/support','/forgot-password','/reset-password','/login','/pro/login','/admin/login','/signup','/pro/signup'].includes(path);
 const [state,setState]=useState(null),[agreements,setAgreements]=useState({}),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function check(signal){
  try{
   const r=await fetch('/api/legal?status=1',{cache:'no-store',signal}),d=await r.json();
   if(!r.ok||typeof d.required!=='boolean')throw Error(d.error||'Policy status unavailable');
   if(!signal?.aborted){setState(d);setError('');}
  }catch(e){if(!signal?.aborted){setState(null);setError('Could not verify policy status. Please retry.');}}
 }
 useEffect(()=>{
  const c=new AbortController();setState(null);setAgreements({});check(c.signal);
  const timer=setInterval(()=>check(c.signal),60000);
  return()=>{c.abort();clearInterval(timer);};
 },[path]);
 async function accept(){
  setBusy(true);setError('');
  try{
   const r=await fetch('/api/legal',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({agreements})}),d=await r.json();
   if(!r.ok){if(r.status===409){setAgreements({});await check();}throw Error(d.error||'Acceptance failed');}
   window.location.reload();
  }catch(e){setError(e.message);}finally{setBusy(false);}
 }
 async function logout(){try{const r=await fetch('/api/auth/logout',{method:'POST'});if(!r.ok)throw Error();localStorage.removeItem('pl_user');localStorage.removeItem('pl_profile');window.location.assign('/');}catch{setError('Could not sign out. Please retry.');}}
 if(publicPolicy)return children;
 if(state&&!state.required)return children;
 return <main className="max-w-2xl mx-auto p-6 space-y-4" data-testid="policy-gate">
 <h1 className="text-2xl font-bold">{state?.required?'Review and accept our policies':'Checking policy acceptance'}</h1>
 {error&&<p role="alert">{error}</p>}
 {!state?<button className="underline" onClick={()=>check()}>Retry</button>:<>
 <p>Before continuing, please review and individually accept all three current policies. You may decline by signing out.</p>
 <PolicyChecks policies={state.policies} agreements={agreements} onChange={setAgreements} disabled={busy}/>
 <button className="btn-primary rounded p-3" disabled={busy||!state.policies.every(p=>agreements[p.slug]===p.version)} onClick={accept}>Accept and continue</button>
 </>}
 <button className="underline block" onClick={logout}>Decline / Sign out</button>
 </main>;
}
