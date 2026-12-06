'use client';
export function PolicyChecks({policies,agreements,onChange,disabled=false}){
 return <div className="space-y-3" data-testid="policy-checks">
 {policies.map(p=><div key={p.slug} className="border rounded-lg p-3 space-y-2">
 <details><summary className="font-semibold cursor-pointer">{p.title}</summary><div className="whitespace-pre-wrap text-sm max-h-64 overflow-auto mt-2">{p.content}</div></details>
 <a className="underline text-xs" href={'/'+p.slug} target="_blank" rel="noopener noreferrer">Read full policy</a>
 <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={agreements[p.slug]===p.version} disabled={disabled} onChange={e=>onChange({...agreements,[p.slug]:e.target.checked?p.version:undefined})}/><span>{p.slug==='privacy'?'I acknowledge and accept the Privacy Policy':'I agree to the '+p.title}</span></label>
 </div>)}
 </div>;
}
