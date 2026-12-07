export const PROFILE_FIELDS={firstName:80,lastName:80,street:200,address2:100,city:100,state:80,zipcode:10};
export function profilePatch(body){
 if(!body||typeof body!=='object'||Array.isArray(body))throw Error('Invalid profile');
 const patch={};
 for(const [key,max] of Object.entries(PROFILE_FIELDS)){
  if(!Object.hasOwn(body,key))continue;
  if(typeof body[key]!=='string'||body[key].trim().length>max||/[\x00-\x1f\x7f]/.test(body[key]))throw Error('Invalid '+key);
  patch[key]=body[key].trim();
 }
 if(patch.zipcode&&!/^\d{5}(-\d{4})?$/.test(patch.zipcode))throw Error('Enter a valid US ZIP code');
 if(!Object.keys(patch).length)throw Error('No editable profile fields supplied');
 return patch;
}
export function clientProfileView(user,profile){
 const p=profile||{},view={id:p.id||user.id,userId:user.id,email:user.email,phone:user.phone||'',verifiedEmail:user.verifiedEmail===true,verifiedPhone:user.verifiedPhone===true};
 for(const field of Object.keys(PROFILE_FIELDS))view[field]=typeof p[field]==='string'?p[field]:'';
 if(!view.firstName&&!view.lastName){const names=String(user.name||'').trim().split(/\s+/);view.firstName=names.shift()||'';view.lastName=names.join(' ');}
 return view;
}
