'use client';
import {useEffect,useState} from 'react';
import {Card} from '@/components/ui/card';
import {Button} from '@/components/ui/button';
export default function ReferralReconciliationTab(){
 const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 async function load(){setLoading(true);setError('');try{const r=await fetch('/api/admin/referral-reconciliation',{cache:'no-store'});if(!r.ok)throw Error();setData(await r.json());}catch{setError('Reconciliation report unavailable');setData(null);}finally{setLoading(false);}}
 useEffect(()=>{load();},[]);
 return <Card className="p-5 space-y-4"><div className="flex justify-between gap-3"><div><h3 className="font-semibold">Referral reconciliation</h3><p className="text-sm text-muted-foreground">Read-only accounting review. No balances are changed.</p></div><Button onClick={load} disabled={loading}>Refresh</Button></div>{error&&<p role="alert">{error}</p>}{data&&<><p>Pending: {data.pending} · Completed: {data.completed}</p><h4 className="font-semibold">Pending claims</h4><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th>Profile</th><th>Referrer</th><th>Attempts</th><th>Next retry</th></tr></thead><tbody>{data.rows.map(r=><tr key={r.profileId}><td>{r.profileId}</td><td>{r.referrerId}</td><td>{r.attempts||0}</td><td>{r.nextAttemptAt||'Eligible'}</td></tr>)}</tbody></table></div><h4 className="font-semibold">Historical review candidates</h4><p className="text-sm">{data.legacyNotice}</p><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th>Transaction</th><th>Profile</th><th>Credits</th><th>Created</th></tr></thead><tbody>{data.legacyReviewCandidates.map((r,i)=><tr key={r.id||i}><td>{r.id}</td><td>{r.proId}</td><td>{r.amount}</td><td>{r.createdAt}</td></tr>)}</tbody></table></div></>}</Card>;
}
