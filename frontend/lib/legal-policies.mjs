import {createHash} from 'node:crypto';
export const DEFAULT_PAGES = {
  terms: { title: 'Terms of Service', content: '# Terms of Service\n\nLast updated: Jan 1, 2026\n\n## Acceptance\nBy using Punchlistings you agree to these terms.\n\n## Services\nPunchlistings connects homeowners with service professionals.\n\n## Credits & Payments\nCredits are non-refundable except at admin discretion.\n\n## User Conduct\nYou agree not to misuse the platform or submit fraudulent requests.\n\n## Limitation of Liability\nPunchlistings is not liable for the quality of services provided by pros.\n\n## Contact\ncontact@punchlistings.com' },
  privacy: { title: 'Privacy Policy', content: '# Privacy Policy\n\nLast updated: Jan 1, 2026\n\n## Data We Collect\nWe collect name, email, address, and service history.\n\n## How We Use It\nTo match you with service providers and improve the platform.\n\n## Data Sharing\nWe never sell your data. We share minimal info with pros you\'ve unlocked.\n\n## Cookies\nWe use session cookies for authentication only.\n\n## Your Rights\nYou may request data deletion at any time via contact@punchlistings.com.' },
  guidelines: { title: 'Community Guidelines', content: '# Community Guidelines\n\nLast updated: Jan 1, 2026\n\n## Be Respectful\nTreat all users with respect regardless of background.\n\n## Honest Reviews\nOnly leave reviews for services you\'ve genuinely received.\n\n## No Spam\nDo not post duplicate or irrelevant content in the forum.\n\n## Report Issues\nUse the report button for inappropriate content. Do not retaliate.\n\n## Consequences\nViolations may result in suspension or permanent ban.' },
  support: { title: 'Help & Support', content: '# Help & Support\n\n## Getting Started\n- Clients: Post a request and pros will contact you\n- Pros: Set up your profile, buy credits, reveal leads\n\n## Billing & Credits\n- Credits are used to unlock client contact info\n- Purchase credits from your wallet page\n- Contact support for billing issues\n\n## Disputes\nFor unresolved disputes with a pro or client, open a Help request.\n\n## Contact Us\nEmail: support@punchlistings.com\nResponse time: 1-2 business days' },
};
export const POLICY_FIELDS={terms:'acceptedTos',privacy:'acceptedPrivacy',guidelines:'acceptedGuidelines'};
export const POLICY_SLUGS=Object.keys(POLICY_FIELDS);
export function policyView(slug,row){
 const p=row||DEFAULT_PAGES[slug];
 if(!p||typeof p.title!=='string'||!p.title.trim()||typeof p.content!=='string'||!p.content.trim())throw Error('Policy unavailable');
 const version=createHash('sha256').update(JSON.stringify([slug,p.title,p.content,p.revision||null,p.updatedAt||null])).digest('hex');
 return {slug,title:p.title,content:p.content,version,updatedAt:p.updatedAt||null,isDefault:!row||row.isDefault===true};
}
export async function currentPolicies(D){
 const rows=await D.collection('cms_pages').find({slug:{$in:POLICY_SLUGS}}).toArray();
 return POLICY_SLUGS.map(slug=>policyView(slug,rows.find(p=>p.slug===slug)));
}
export function acceptanceStatus(user,policies){
 return policies.map(p=>{const a=user?.[POLICY_FIELDS[p.slug]];return {slug:p.slug,title:p.title,version:p.version,accepted:a?.version===p.version&&Number.isFinite(new Date(a?.at||'invalid').getTime()),acceptedAt:a?.at||null,acceptedVersion:a?.version||null};});
}
export function hasCurrentAcceptance(user,policies){return policies.length===3&&acceptanceStatus(user,policies).every(p=>p.accepted);}
export function acceptancePatch(agreements,policies,now=new Date()){
 if(!agreements||typeof agreements!=='object'||Array.isArray(agreements)||policies.length!==3||!policies.every(p=>agreements[p.slug]===p.version))return null;
 return Object.fromEntries(policies.map(p=>[POLICY_FIELDS[p.slug],{at:now,version:p.version}]));
}
// Snapshot the actual prior value, not a normalized or upgraded interpretation
// of it. Legacy dates/versions may be valid historical evidence but never prove
// acceptance of today's policy. Stable keys prevent preserving a snapshot twice.
export function acceptanceEvidenceToPreserve(user,now=new Date()){
 const history=Array.isArray(user.policyAcceptanceHistory)?user.policyAcceptanceHistory:[];
 return Object.entries(POLICY_FIELDS).flatMap(([slug,field])=>{
  const value=user[field];
  if(value===undefined||value===null)return [];
  const evidenceKey=createHash('sha256').update(JSON.stringify([slug,value])).digest('hex');
  if(history.some(record=>record?.evidenceKey===evidenceKey))return [];
  return [{slug,field,version:value?.version??null,at:value?.at??null,
    evidence:value,evidenceKey,evidenceSource:'previousAcceptanceField',preservedAt:now}];
 });
}
export async function archivePolicy(D,p){
 const {updatedAt,...rest}=p;
 const doc={id:p.version,...rest,...(updatedAt!=null?{updatedAt}:{}),archivedAt:new Date()};
 await D.collection('policy_versions').updateOne({_id:p.version},{$setOnInsert:doc},{upsert:true});
}
export async function archivePolicies(D,policies){for(const p of policies)await archivePolicy(D,p);}
