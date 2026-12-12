'use client';
import {useEffect,useState} from 'react';
import {Card} from '@/components/ui/card';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
export default function AccountVerification({onVerified}){
 const [status,setStatus]=useState(null),[phone,setPhone]=useState(''),[codes,setCodes]=useState({email:'',phone:''}),[sent,setSent]=useState({}),[busy,setBusy]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState('');
 async function load(signal){
  try{
   const r=await fetch('/api/auth/verification',{cache:'no-store',signal});const d=await r.json();
   if(!r.ok)throw Error(d.error||'Verification status unavailable');
   if(!signal?.aborted){setStatus(d);setPhone(d.phone||'');setError('');return d;}
  }catch(e){if(!signal?.aborted)setError(e.message);}
 }
 useEffect(()=>{const c=new AbortController();load(c.signal);return()=>c.abort();},[]);
 async function submit(channel,action){
  if(busy)return;
  setBusy(channel);setError('');setMessage('');
  try{
   const r=await fetch('/api/auth/verification',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({channel,action,...(action==='send'&&channel==='phone'?{phone}:{}),...(action==='confirm'?{code:codes[channel]}:{})})});
   const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'Verification failed');
   if(action==='confirm'||d.alreadyVerified){setSent(s=>({...s,[channel]:false}));setCodes(s=>({...s,[channel]:''}));const fresh=await load();if(fresh){setMessage(channel==='email'?(fresh.role==='pro'?'Professional account email verified.':'Email verified. Your professional can now deliver estimates and invoices to your account.'):'Phone verified.');onVerified?.(fresh);}}
   else{setSent(s=>({...s,[channel]:true}));setCodes(s=>({...s,[channel]:''}));setMessage('Code requested. Check your '+(channel==='email'?'inbox and junk folder':'text messages')+'. It expires in 10 minutes.');}
  }catch(e){
   if(action==='send'){
    setSent(s=>({...s,[channel]:false}));
    setCodes(s=>({...s,[channel]:''}));
   }
   if(action==='confirm'&&channel==='phone'){
    setPhone(status?.phone||'');
    setSent(s=>({...s,phone:false}));
    setCodes(s=>({...s,phone:''}));
   }
   setError(e.message);
  }
  finally{setBusy('');}
 }
 return <Card className="p-4 space-y-4 mb-5" data-testid="account-verification">
 <h2 className="font-semibold text-lg">Verify your contact information</h2>
 <p className="text-sm text-muted-foreground">{status?.role==='pro'?'Verify your sign-in email and personal phone number to confirm ownership and earn verification points. Separate business contact details are not verified by this process.':'Verify your email to receive estimates and invoices from professionals. Verify your phone to confirm ownership of your contact number.'}</p>
 {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
 {message&&<p role="status" className="text-sm">{message}</p>}
 {!status?<Button variant="outline" onClick={()=>load()}>Reload verification status</Button>:<div className="grid gap-4 md:grid-cols-2">
 {['email','phone'].map(channel=>{
 const verified=channel==='email'?status.verifiedEmail:status.verifiedPhone&&phone===status.phone;
 return <div className="space-y-2 border rounded-lg p-3" key={channel}>
  <label className="font-medium block" htmlFor={'verify-'+channel}>{channel==='email'?(status.role==='pro'?'Sign-in email':'Email address'):'Phone number'} — {verified?'Verified':'Not verified'}</label>
 <Input id={'verify-'+channel} type={channel==='email'?'email':'tel'} value={channel==='email'?status.email:phone} readOnly={channel==='email'} disabled={!!busy} onChange={e=>{setPhone(e.target.value);setSent(s=>({...s,phone:false}));}} placeholder="+1 404 555 0123"/>
 {!verified&&<Button variant="outline" disabled={!!busy||(channel==='phone'&&!phone.trim())} onClick={()=>submit(channel,'send')}>{sent[channel]?'Resend code':'Send verification code'}</Button>}
 {!verified&&sent[channel]&&<div className="space-y-2"><label htmlFor={'code-'+channel} className="text-sm">Six-digit code</label><Input id={'code-'+channel} autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={codes[channel]} onChange={e=>setCodes(s=>({...s,[channel]:e.target.value.replace(/\D/g,'').slice(0,6)}))}/><Button disabled={!!busy||codes[channel].length!==6} onClick={()=>submit(channel,'confirm')}>Verify {channel}</Button></div>}
 </div>;
 })}
 </div>}
 </Card>;
}
