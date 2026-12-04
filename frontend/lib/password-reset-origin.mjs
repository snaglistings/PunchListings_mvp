export function passwordResetOrigin(value,environment){
 if(typeof value!=='string'||!value.trim())return null;
 try{
  const u=new URL(value);
  if(u.username||u.password||u.search||u.hash||u.pathname!=='/')return null;
  if(u.protocol==='https:')return u.origin;
  if(environment!=='production'&&u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname))return u.origin;
 }catch{}
 return null;
}
