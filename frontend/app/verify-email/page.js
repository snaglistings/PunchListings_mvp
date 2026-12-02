'use client';
import {useState} from 'react';
export default function VerifyEmail(){
 const [message,setMessage]=useState('Confirm your email address.');
 const [busy,setBusy]=useState(false);
 async function submit(resend){
 setBusy(true);
 try {
 const token=new URLSearchParams(window.location.hash.slice(1)).get('token');
 const response=await fetch('/api/auth/'+(resend?'resend-verification':'verify-email'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(resend?{}:{token})});
 if(response.ok&&!resend) window.history.replaceState(null,'',window.location.pathname);
 setMessage(response.ok?(resend?'If eligible, a new verification email was requested.':'Email verified successfully.'):'Unable to complete request. Sign in and request a new link.');
 } catch {setMessage('Request failed. Try again.');} finally {setBusy(false);}
 }
 return <main className="max-w-lg mx-auto p-8"><h1 className="text-2xl font-bold">Verify your email</h1><p role="status">{message}</p><button disabled={busy} onClick={()=>submit(false)} className="p-3 underline">Confirm email</button><button disabled={busy} onClick={()=>submit(true)} className="p-3 underline">Request new link</button></main>;
}
