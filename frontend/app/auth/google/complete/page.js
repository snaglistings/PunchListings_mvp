'use client';
import {useEffect,useState} from 'react';
export default function GoogleComplete(){
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const c=new AbortController();
    fetch('/api/auth/me',{cache:'no-store',signal:c.signal}).then(async r=>{
      if(!r.ok)throw Error();const d=await r.json();
      if(c.signal.aborted)return;
      if(!['client','pro'].includes(d?.user?.role)||typeof d.user.id!=='string'||!d.profile||d.profile.userId!==d.user.id)throw Error();
      localStorage.removeItem('pl_token');localStorage.removeItem('pl_refresh_token');
      localStorage.setItem('pl_user',JSON.stringify(d.user));localStorage.setItem('pl_profile',JSON.stringify(d.profile));
      window.location.replace(d.user.role==='pro'?'/pro/dashboard':'/client/dashboard');
    }).catch(()=>{if(!c.signal.aborted)setFailed(true);});
    return ()=>c.abort();
  },[]);
  return <main className="p-8 text-center"><p role="status">{failed?'Unable to complete Google sign-in.':'Completing sign-in…'}</p>{failed&&<a href="/login">Return to sign in</a>}</main>;
}
