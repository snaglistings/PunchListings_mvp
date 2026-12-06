// Canonical logical Trades reuse existing services records and stable IDs.
export class CatalogError extends Error {}
const fail=message=>{throw new CatalogError(message)};
const id=x=>typeof x==='string'&&x.length>0&&x.length<=128&&x.trim()===x;
const array=x=>Array.isArray(x);
const list=x=>{if(!array(x)||x.length>500||x.some(v=>!id(v))||new Set(x).size!==x.length)fail('Invalid or duplicate catalog identifiers');return x};
const one=(rows,label)=>{if(rows.length!==1)fail('Unknown or ambiguous '+label);return rows[0]};
export const validCost=n=>Number.isSafeInteger(n)&&n>0&&n<=100000;
export function catalogView(trades,skills,industries=[]){
 const trade=(value,legacy=false,active=true)=>one(trades.filter(t=>(t.id===value||(legacy&&t.slug===value))&&(!active||t.active!==false)),'trade');
 const skill=(value,legacy=false,active=true)=>{
  const s=one(skills.filter(k=>(k.id===value||(legacy&&k.slug===value))&&(!active||k.active!==false)),'skill');
  const t=trade(s.tradeId??s.serviceId??s.serviceSlug,true,active);
  if((s.tradeId&&s.tradeId!==t.id)||(s.serviceId&&s.serviceId!==t.id)||(s.serviceSlug&&s.serviceSlug!==t.slug))fail('Conflicting skill parent');
  return {...s,tradeId:t.id};
 };
 return {trades,skills,industries,trade,skill};
}
export async function loadCatalog(D){
 const [trades,skills,industries]=await Promise.all(['services','skills','industries'].map(n=>D.collection(n).find({}).toArray()));
 return catalogView(trades,skills,industries);
}
export function validateQualifications(input,c){
 if(!array(input)||input.length>100)fail('Invalid qualifications');
 const seen=new Set();
 return input.map(q=>{
  if(!q||!id(q.tradeId)||seen.has(q.tradeId))fail('Duplicate or invalid trade selection');
  seen.add(q.tradeId);const t=c.trade(q.tradeId);
  const skillIds=list(q.skillIds??[]);
  for(const s of skillIds)if(c.skill(s).tradeId!==t.id)fail('Skill does not belong to selected trade');
  return {tradeId:t.id,skillIds};
 });
}
export function legacyQualifications(p,c,joins=[]){
 const by=new Map(),issues=[];
 const values=(v,field)=>{if(v==null)return [];if(!array(v)){issues.push({field,value:v});return []}return v};
 const add=(t,s)=>{if(!by.has(t.id))by.set(t.id,new Set());if(s)by.get(t.id).add(s.id)};
 for(const value of [...values(p.services,'services'),...values(p.serviceIds,'serviceIds')]){
  try{add(c.trade(value,true,false))}catch{issues.push({field:'services/serviceIds',value})}
 }
 for(const value of [...values(p.skillIds,'skillIds'),...joins.map(j=>j.skillId)]){
  // Legacy skillIds can contain actual skill IDs or service IDs; never guess when both resolve.
  let s,t;try{s=c.skill(value,true,false)}catch{}try{t=c.trade(value,true,false)}catch{}
  if(s&&!t){try{add(c.trade(s.tradeId,false,false),s)}catch{issues.push({field:'skillIds',value})}}
  else if(t&&!s)add(t);
  else issues.push({field:'skillIds',value});
 }
 return {qualifications:[...by].map(([tradeId,ss])=>({tradeId,skillIds:[...ss]})),issues};
}
export function classifyLead(body,c,{active=true}={}){
 const values=[body.tradeId,body.serviceId,body.serviceSlug].filter(v=>v!=null&&v!=='');
 if(!values.length)fail('Trade required');
 const trades=values.map(v=>c.trade(v,true,active));
 if(trades.some(t=>t.id!==trades[0].id))fail('Conflicting trade identifiers');
 const t=trades[0],requiredSkillIds=list(body.requiredSkillIds??[]);
 for(const s of requiredSkillIds)if(c.skill(s,false,active).tradeId!==t.id)fail('Skill does not belong to lead trade');
 return {tradeId:t.id,requiredSkillIds,serviceId:t.id,serviceSlug:t.slug};
}
export function qualificationProjection(q,c){
 const trades=q.map(x=>c.trade(x.tradeId,false,false));
 return {services:trades.map(t=>t.slug),serviceIds:trades.map(t=>t.id),skillIds:q.flatMap(x=>x.skillIds),industryId:trades[0]?.industryId??null};
}
export function validateMatch(input,q,c){
 if(!input||typeof input.enabled!=='boolean'||!Number.isFinite(input.radiusMiles)||input.radiusMiles<0||input.radiusMiles>10000||!validCost(input.maxCreditCost))fail('Invalid matching preferences');
 const selections=validateQualifications(input.selections??[],c);
 for(const s of selections){
  const qualification=q.find(x=>x.tradeId===s.tradeId);
  if(!qualification||s.skillIds.some(x=>!qualification.skillIds.includes(x)))fail('Matching must be within qualifications');
 }
 if(input.enabled&&(!selections.length||selections.some(s=>!s.skillIds.length)||input.radiusMiles<=0))fail('Explicit matching selections and positive radius required');
 return {enabled:input.enabled,radiusMiles:input.radiusMiles,maxCreditCost:input.maxCreditCost,selections};
}
export function matchesQualifications(p,l){
 const q=p.qualifications?.find(x=>x.tradeId===l.tradeId);
 return !!q&&array(l.requiredSkillIds)&&l.requiredSkillIds.every(s=>q.skillIds.includes(s));
}
export function matchesExplicit(p,l,cost){
 const a=p.autoMatch||{},s=a.selections?.find(x=>x.tradeId===l.tradeId);
 if(p.taxonomyVersion!==1||a.enabled!==true||!s||!Array.isArray(l.requiredSkillIds)||!l.requiredSkillIds.length||!matchesQualifications(p,l)||!l.requiredSkillIds.every(x=>s.skillIds.includes(x))||!validCost(cost)||!validCost(a.maxCreditCost)||cost>a.maxCreditCost||!Number.isFinite(a.radiusMiles)||a.radiusMiles<=0)return false;
 const coords=[p.lat,p.lng,l.lat,l.lng];if(!coords.every(Number.isFinite)||Math.abs(p.lat)>90||Math.abs(l.lat)>90||Math.abs(p.lng)>180||Math.abs(l.lng)>180)return false;
 const r=Math.PI/180,h=Math.sin((l.lat-p.lat)*r/2)**2+Math.cos(p.lat*r)*Math.cos(l.lat*r)*Math.sin((l.lng-p.lng)*r/2)**2;
 return 3958.8*2*Math.asin(Math.min(1,Math.sqrt(h)))<=a.radiusMiles;
}
export function validateFilters(input,c){
 const tradeIds=list(input?.tradeIds??[]),skillIds=list(input?.skillIds??[]);
 for(const t of tradeIds)c.trade(t);
 for(const s of skillIds)c.skill(s);
 return {tradeIds,skillIds};
}
export function matchesLeadFilter(l,f){
 const trades=f?.tradeIds??[],skills=f?.skillIds??[];
 return (!trades.length||trades.includes(l.tradeId??l.serviceId))&&(!skills.length||(l.requiredSkillIds??[]).some(x=>skills.includes(x)));
}
export function priceRule(trade,skillIds,zip,rules,defaultCost){
 const active=rules.filter(r=>r.active===true);
 const tradeRule=r=>(r.tradeId??null)===trade.id||(!r.tradeId&&r.serviceSlug===trade.slug);
 const select=(filter)=>{const rows=active.filter(filter);if(rows.length>1)fail('Conflicting pricing rules');if(rows.length&&!validCost(rows[0].creditCost))fail('Invalid configured price');return rows[0]};
 const forSkill=s=>select(r=>tradeRule(r)&&r.skillId===s&&r.zip===zip&&zip!=null)||select(r=>tradeRule(r)&&r.skillId===s&&r.zip==null);
 const skillRules=skillIds.map(forSkill).filter(Boolean);
 if(new Set(skillRules.map(r=>r.creditCost)).size>1)fail('Conflicting skill prices require an individual administrator price');
 const rule=skillRules[0]||select(r=>tradeRule(r)&&r.skillId==null&&r.zip===zip&&zip!=null)||select(r=>tradeRule(r)&&r.skillId==null&&r.zip==null);
 const global=()=>select(r=>!r.tradeId&&!r.serviceSlug&&r.skillId==null&&r.zip===zip&&zip!=null)||select(r=>!r.tradeId&&!r.serviceSlug&&r.skillId==null&&r.zip==null);
 const selected=rule??(trade.creditCost==null?global():null);
 const base=trade.creditCost??defaultCost,final=selected?.creditCost??base;
 if(!validCost(base)||!validCost(final))fail('Invalid configured trade price');
 return {baseCost:base,adjustedCost:final,ruleId:selected?.id??null,ruleRevision:selected?.revision??null,override:selected??null,reason:selected?'Administrator pricing rule':'Trade base price'};
}
