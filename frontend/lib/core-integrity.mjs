export const isAdmin=u=>!!u&&['admin','subAdmin'].includes(u.role);
export const ownsPro=(u,p)=>!!u&&!!p&&u.role==='pro'&&u.id===p.userId;
export const ownsJob=(u,j)=>!!u&&u.role==='client'&&u.id===j.clientId;
export const pick=(obj,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(obj||{},k)).map(k=>[k,obj[k]]));
export const profileFields=['firstName','lastName','ownerName','businessName','bio','description','phone','website','street','city','state','zip','zipcode','businessStreet','businessCity','businessState','businessZipcode','sameAsHomeAddress','services','serviceRadius','radiusMiles','yearsExperience','profileImage','avatar','logo','portfolio','proInsurances','proLicenses','proCertificates','businessPhone','businessEmail'];
export const profilePatch=b=>pick(b,profileFields);
export const publicProfile=p=>pick(p,['id','businessName','ownerName','bio','description','city','state','zip','services','rating','reviewCount','yearsExperience','profileImage','avatar','logo','portfolio','verifiedEmail','verifiedPhone','industryId','skillIds']);
export const publicJob=j=>pick(j,['id','title','skills','zip','budget','timing','status','createdAt','leadId']);
export const publicLead=l=>pick(l,['id','zip','serviceId','serviceSlug','budget','preferredDate','status','createdAt','expiresAt','creditCost','basePrice','priceReason','leadType','isGuaranteed']);
export const canSeeLead=(u,l,p)=>isAdmin(u)||ownsJob(u,l)||(ownsPro(u,p)&&Array.isArray(l.revealedBy)&&l.revealedBy.includes(p.id));
export async function ownedProfile(D,u,id){
 if(!u||u.role!=='pro'||typeof id!=='string')return null;
 return D.collection('pro_profiles').findOne({userId:u.id,$or:[{id},{userId:id}]});
}
