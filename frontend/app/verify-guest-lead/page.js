'use client';
import {useEffect,useState} from 'react';
export default function VerifyGuestLead(){
 const [data,setData]=useState(null),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{const p=new URLSearchParams(window.location.hash.slice(1));const id=p.get('id'),token=p.get('token');window.history.replaceState(null,'',window.location.pathname);if(id&&token)setData({id,token});else setStatus('Open the original verification email to continue.');},[]);
 async function confirm(){setBusy(true);try{const r=await fetch('/api/leads/'+encodeURIComponent(data.id)+'/verify-email',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'verify',token:data.token})});if(!r.ok)throw Error('Verification unavailable or expired.');setStatus('Your verified request has been published.');setData(null);}catch(e){setStatus(e.message);}finally{setBusy(false);}}
 return <main className="max-w-lg mx-auto p-8 space-y-4"><h1 className="text-2xl font-semibold">Verify your service request</h1><p>Confirm that you submitted this request before it becomes visible to professionals.</p>{data&&<button className="rounded bg-blue-700 text-white px-4 py-2" onClick={confirm} disabled={busy}>{busy?'Verifying…':'Verify and publish'}</button>}<p role="status">{status}</p></main>;
}
