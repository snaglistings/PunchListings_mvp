'use client';
import {useEffect,useState} from 'react';
export default function GoogleAccountLink(){
  const [enabled,setEnabled]=useState(false),[unlinkEnabled,setUnlinkEnabled]=useState(false),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    const c=new AbortController();
    fetch('/api/auth/google/status',{cache:'no-store',signal:c.signal}).then(r=>r.ok?r.json():null).then(d=>{if(!c.signal.aborted){setEnabled(d?.linkEnabled===true);setUnlinkEnabled(d?.unlinkEnabled===true);}}).catch(()=>{});
    return ()=>c.abort();
  },[]);
  async function link(){
    if(!enabled||busy||!password)return;
    setBusy(true);setError('');
    try{
      const r=await fetch('/api/auth/google/link/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});
      setPassword('');
      if(!r.ok)throw Error();const d=await r.json();const u=new URL(d.authorizationUrl);
      if(u.origin!=='https://accounts.google.com'||u.pathname!=='/o/oauth2/v2/auth')throw Error();
      window.location.assign(u.href);
    }catch{setError('Unable to link Google account. Confirm your current password and verified email, then retry.');setBusy(false);}
  }
  async function unlink(){
    if(!unlinkEnabled||busy||!password||!window.confirm('Disconnect Google sign-in and sign out all sessions? You will need your password to sign in again.'))return;
    setBusy(true);setError('');
    try{
      const r=await fetch('/api/auth/google/unlink',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});
      const data=await r.json();setPassword('');
      if(!r.ok||data?.ok!==true)throw Error();
      for(const key of ['pl_user','pl_profile','pl_token','pl_refresh_token'])localStorage.removeItem(key);
      window.location.replace('/login');
    }catch{setPassword('');setError('Unable to disconnect. Confirm your verified email and current password.');setBusy(false);}
  }
  return <section className="space-y-2 border rounded-lg p-3" data-testid="google-account-link">
    <h3 className="font-semibold">Google account sign-in</h3>
    <p className="text-sm text-muted-foreground">{enabled?'Link your verified Google email to this account. Your current password is required.':'Google account linking is currently unavailable.'}</p>
    {(enabled||unlinkEnabled)&&<><label htmlFor="google-link-password">Current password</label><input className="border rounded p-2 w-full" id="google-link-password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} disabled={busy}/></>}
    <button type="button" className="btn-primary rounded px-3 py-2 disabled:opacity-50" disabled={!enabled||busy||!password} onClick={link}>Link Google account</button>
    <button type="button" className="border rounded px-3 py-2 disabled:opacity-50" disabled={!unlinkEnabled||busy||!password} onClick={unlink}>Disconnect Google account</button>
    {error&&<p role="alert" className="text-sm">{error}</p>}
  </section>;
}
