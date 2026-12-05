'use client';
import {useEffect,useState} from 'react';
import {Card} from '@/components/ui/card';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import AccountVerification from '@/components/AccountVerification';
const fields=[['firstName','First name','given-name',80],['lastName','Last name','family-name',80],['street','Street address','address-line1',200],['address2','Apartment / unit','address-line2',100],['city','City','address-level2',100],['state','State','address-level1',80],['zipcode','ZIP code','postal-code',10]];
const editable=p=>Object.fromEntries(fields.map(([k])=>[k,p?.[k]||'']));
export default function ClientProfile({onSaved}){
 const [saved,setSaved]=useState(null),[form,setForm]=useState({}),[busy,setBusy]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
 async function load(signal){
  setBusy(true);setError('');setMessage('');
  try{
   const r=await fetch('/api/client/profile',{cache:'no-store',signal});const d=await r.json();
   if(!r.ok||!d.profile)throw Error(d.error||'Could not load profile');
   if(!signal?.aborted){setSaved(d.profile);setForm(editable(d.profile));}
  }catch(e){if(!signal?.aborted)setError(e.message);}
  finally{if(!signal?.aborted)setBusy(false);}
 }
 useEffect(()=>{const c=new AbortController();load(c.signal);return()=>c.abort();},[]);
 const dirty=!!saved&&fields.some(([k])=>form[k]!==saved[k]);
 async function save(e){
  e.preventDefault();if(busy||!dirty)return;
  setBusy(true);setError('');setMessage('');
  try{
   const r=await fetch('/api/client/profile',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(form)});const d=await r.json();
   if(!r.ok||!d.ok)throw Error(d.error||'Could not save profile');
   setSaved(d.profile);setForm(editable(d.profile));onSaved?.(d);setMessage('Profile saved successfully.');
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }
 return <div className="space-y-4" data-testid="client-profile-editor">
 <Card className="p-4 md:p-6 space-y-4">
 <h2 className="text-xl font-semibold">My Profile</h2>
 <p className="text-sm text-muted-foreground">Update your personal information and address. Use contact verification below to manage your phone number.</p>
 {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
 {message&&<p role="status" className="text-sm">{message}</p>}
 {!saved?<Button variant="outline" disabled={busy} onClick={()=>load()}>{busy?'Loading profile…':'Retry'}</Button>:
 <form onSubmit={save} className="space-y-4">
 <div className="grid gap-3 sm:grid-cols-2">
 {fields.map(([k,label,auto,max])=><div key={k} className={k==='street'||k==='address2'?'sm:col-span-2':''}>
 <Label htmlFor={'profile-'+k}>{label}</Label><Input id={'profile-'+k} autoComplete={auto} maxLength={max} disabled={busy} value={form[k]||''} onChange={e=>setForm(f=>({...f,[k]:e.target.value}))}/>
 </div>)}
 </div>
 <div className="flex flex-wrap gap-2">
 <Button type="submit" disabled={busy||!dirty}>{busy?'Saving…':'Save changes'}</Button>
 <Button type="button" variant="outline" disabled={busy||!dirty} onClick={()=>{setForm(editable(saved));setMessage('');setError('');}}>Cancel changes</Button>
 <Button type="button" variant="outline" disabled={busy} onClick={()=>{if(!dirty||window.confirm('Discard unsaved profile changes?'))load();}}>Reload profile</Button>
 </div></form>}
 </Card>
 <AccountVerification/>
 <Card className="p-4"><h3 className="font-semibold">Account security</h3><p className="text-sm text-muted-foreground">Your sign-in email cannot be changed from this form. Contact support if you need to change it.</p><a className="text-sm underline" href="/forgot-password">Reset password</a></Card>
 </div>;
}
