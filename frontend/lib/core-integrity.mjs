import {professionalVerification} from './account-verification.mjs';
export const isAdmin=u=>!!u&&['admin','subAdmin'].includes(u.role);
export const ownsPro=(u,p)=>!!u&&!!p&&u.role==='pro'&&u.id===p.userId;
export const ownsJob=(u,j)=>!!u&&u.role==='client'&&u.id===j.clientId;
export const pick=(obj,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(obj||{},k)).map(k=>[k,obj[k]]));
export const profileFields=['firstName','lastName','ownerName','businessName','bio','description','website','street','city','state','zip','zipcode','businessStreet','businessCity','businessState','businessZipcode','sameAsHomeAddress','services','serviceRadius','radiusMiles','yearsExperience','profileImage','avatar','logo','portfolio','proInsurances','proLicenses','proCertificates','businessPhone','businessEmail','avatarUrl','hourlyRate'];
export const profilePatch=b=>{
 const p=pick(b,profileFields);
 if('hourlyRate' in p&&(!Number.isFinite(p.hourlyRate)||p.hourlyRate<0))delete p.hourlyRate;
 if(b?.autoMatch&&typeof b.autoMatch==='object'&&!Array.isArray(b.autoMatch)){
  const a=b.autoMatch,settings={};
  if(typeof a.enabled==='boolean')settings.enabled=a.enabled;
  const services=a.services??a.skills;
  if(Array.isArray(services)&&services.every(s=>typeof s==='string'))settings.services=services.slice(0,100);
  if(Array.isArray(a.zipCodes)&&a.zipCodes.every(s=>typeof s==='string'))settings.zipCodes=a.zipCodes.slice(0,100);
  for(const key of ['radius','radiusMiles','maxCreditCost'])if(Number.isFinite(a[key])&&a[key]>=0&&a[key]<=10000)settings[key]=a[key];
  p.autoMatch=settings;
 }
 return p;
};
export const publicProfile=p=>({...pick(professionalVerification(p),['id','businessName','ownerName','bio','description','city','state','zip','services','rating','reviewCount','yearsExperience','profileImage','avatar','logo','avatarUrl',...(['verifiedEmail','verifiedPhone'].filter(k=>Object.hasOwn(p,k))),'industryId','skillIds','qualifications','hourlyRate']),portfolio:(Array.isArray(p.portfolio)?p.portfolio:[]).filter(v=>typeof v==='string'&&/^https:\/\//i.test(v))});
export const publicJob=j=>pick(j,['id','title','skills','zip','budget','timing','status','createdAt','leadId']);
export const publicLead=l=>pick(l,['id','zip','serviceId','serviceSlug','tradeId','requiredSkillIds','budget','preferredDate','status','createdAt','expiresAt','creditCost','basePrice','priceReason','leadType','isGuaranteed']);
export const canSeeLead=(u,l,p)=>isAdmin(u)||ownsJob(u,l)||(ownsPro(u,p)&&Array.isArray(l.revealedBy)&&l.revealedBy.includes(p.id));
export async function ownedProfile(D,u,id){
 if(!u||u.role!=='pro'||typeof id!=='string')return null;
 return D.collection('pro_profiles').findOne({userId:u.id,$or:[{id},{userId:id}]});
}

// Financial history records use logical profile IDs without an owner field.
export async function ownedHistoryProfile(D, actor, requestedId) {
 const profile = await ownedProfile(D, actor, requestedId);
 if (!profile || typeof profile.id !== 'string' || !profile.id.trim()) return null;
 const other = await D.collection('pro_profiles').findOne(
  { id: profile.id, _id: { $ne: profile._id } }, { projection: { _id: 1 } }
 );
 return other ? null : profile;
}

export function settingsPatch(body,current){
 if(!body||typeof body!=='object'||Array.isArray(body))throw new Error('invalid settings');
 const result={};
 for(const [key,value] of Object.entries(body)){
  if(['id','_id','updatedAt'].includes(key))continue;
  if(!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(key)||!Object.hasOwn(current||{},key))throw new Error('unknown setting');
  const old=current[key];
  if(key==='headerLabels'){if(!value||typeof value!=='object'||Array.isArray(value)||Object.entries(value).some(([k,v])=>!['findPros','forPros','howItWorks'].includes(k)||typeof v!=='string'||v.length>100))throw new Error('invalid labels');result[key]={...old,...value};continue;}
  if(typeof value==='number'&&(!Number.isSafeInteger(value)||value<0))throw new Error('invalid numeric setting');
  if(typeof value!==typeof old||value===null||typeof value==='object'||(typeof value==='number'&&!Number.isFinite(value)))throw new Error('invalid setting type');
  result[key]=value;
 }
 return result;
}
export function publicProject(p){
 return {...pick(p,['id','title','description','date']),address:pick(p.address,['city','state','zip']),images:(Array.isArray(p.images)?p.images:[]).map(i=>pick(i,['url','before','after','title']))};
}

// Accounting markers are server-only even for the owner-facing profile.
export function privateProfile(p){
 const out={...p};
 for(const key of ['password','_id','paymentGrants','couponGrants','refundGrants','referralGrants','adminAdjustmentGrants','reversalSettlements','boostAccountingPending','leadPurchaseGrants'])delete out[key];
 return out;
}
