'use client';

const REQUIRED_POLICY_SLUGS = new Set(['terms', 'privacy', 'guidelines']);

export function isValidPolicyList(policies) {
 if (!Array.isArray(policies) || policies.length !== REQUIRED_POLICY_SLUGS.size) return false;

 const seen = new Set();
 return policies.every(policy => {
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) return false;
  const {slug, title, version, content} = policy;
  if (!REQUIRED_POLICY_SLUGS.has(slug) || seen.has(slug)) return false;
  if (![title, version, content].every(value => typeof value === 'string' && value.trim())) return false;
  seen.add(slug);
  return true;
 });
}

export function PolicyChecks({policies,agreements,onChange,disabled=false}){
 if (!isValidPolicyList(policies)) return <div data-testid="policy-checks" />;
 return <div className="space-y-3" data-testid="policy-checks">
 {policies.map(p=><div key={p.slug} className="border rounded-lg p-3 space-y-2">
 <details><summary className="font-semibold cursor-pointer">{p.title}</summary><div className="whitespace-pre-wrap break-words text-sm max-h-64 overflow-auto mt-2">{p.content}</div></details>
 <a className="underline text-xs" href={'/'+p.slug} target="_blank" rel="noopener noreferrer">Read full policy (opens in a new tab)</a>
 <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={agreements[p.slug]===p.version} disabled={disabled} onChange={e=>onChange({...agreements,[p.slug]:e.target.checked?p.version:undefined})}/><span>{p.slug==='privacy'?'I acknowledge and accept the Privacy Policy':'I agree to the '+p.title}</span></label>
 </div>)}
 </div>;
}
