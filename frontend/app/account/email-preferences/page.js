'use client';
import {useEffect,useState} from 'react';
export default function EmailPreferences(){
 const [prefs,setPrefs]=useState(null),[status,setStatus]=useState('Loading…'),[busy,setBusy]=useState(false);
 useEffect(()=>{fetch('/api/notifications/email-preferences',{cache:'no-store'}).then(async r=>{if(!r.ok)throw Error();setPrefs(await r.json());setStatus('');}).catch(()=>setStatus('Sign in to manage email preferences.'));},[]);
 async function save(){setBusy(true);try{const r=await fetch('/api/notifications/email-preferences',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(prefs)});setStatus(r.ok?'Preferences saved.':'Unable to save.');}catch{setStatus('Unable to save.');}finally{setBusy(false);}}
 return <main className="max-w-xl mx-auto p-8"><h1 className="text-2xl font-bold">Email preferences</h1><p>Choose optional notifications. Account security emails are separate. Some notification types are not yet available.</p>{prefs&&<><fieldset disabled={busy}>{Object.entries(prefs).map(([key,value])=><label key={key} className="flex gap-3 p-3"><input type="checkbox" checked={value} onChange={e=>setPrefs({...prefs,[key]:e.target.checked})}/>{key.replaceAll('-',' ')}</label>)}</fieldset><button disabled={busy} onClick={save}>Save preferences</button></>}<p role="status">{status}</p></main>;
}
