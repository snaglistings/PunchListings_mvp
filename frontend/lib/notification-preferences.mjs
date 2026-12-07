export const optionalEmailNames=Object.freeze(['credit-purchase','low-credit-balance','dispute-opened','dispute-resolved','new-job-alert','job-match','job-posted','quote-received','quote-accepted','appointment-confirmed','appointment-reminder','new-message','job-completed','review-request','lead-photo-request','job-hired','job-accepted','job-cancelled']);
const names=new Set(optionalEmailNames);
export function readEmailPreferences(user){
 return Object.fromEntries(optionalEmailNames.map(name=>[name,user?.emailPreferences?.[name]===true]));
}
export function emailPreferencePatch(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length>optionalEmailNames.length)return null;
 const entries=Object.entries(body);
 if(entries.some(([k,v])=>!names.has(k)||typeof v!=='boolean'))return null;
 return Object.fromEntries(entries.map(([k,v])=>['emailPreferences.'+k,v]));
}
export async function preferenceAccount(D,actor){
 if(!actor||typeof actor.id!=='string'||!actor.id||!['client','pro'].includes(actor.role))return null;
 const rows=await D.collection('users').find({id:actor.id}).limit(2).toArray();
 const u=rows[0];
 if(rows.length!==1||u._id==null||u.role!==actor.role||u.email!==actor.email||(u.status!=null&&u.status!=='active')||(u.tokenVersion||0)!==(actor.tokenVersion||0))return null;
 return u;
}
export const preferenceAccountFilter=u=>({_id:u._id,id:u.id,role:u.role,email:u.email,
 status:Object.hasOwn(u,'status')?u.status:{$exists:false},tokenVersion:Object.hasOwn(u,'tokenVersion')?u.tokenVersion:{$exists:false}});
