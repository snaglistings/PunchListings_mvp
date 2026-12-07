// Local identity unlink only. No Google token revocation; no credential or provider calls.
import {assertGoogleAuthIndexes} from './google-auth-schema.mjs';
import {reserveOAuthStart,readOAuthJson} from './google-oauth-state.mjs';
const deny=()=>{throw Error('GOOGLE_UNLINK_REJECTED');};
const same=(a,b)=>a!=null&&b!=null&&(a===b||(typeof a.equals==='function'&&a.equals(b)));
export function googleUnlinkConfig(env=process.env){
  if(env.APP_ENV!=='production'||env.NODE_ENV!=='production'||env.GOOGLE_OAUTH_STORAGE_QUALIFIED!=='true'||env.GOOGLE_OAUTH_UNLINK_APPROVED!=='true')return null;
  try{const u=new URL(env.APP_ORIGIN);return u.protocol==='https:'&&u.origin===env.APP_ORIGIN?u.origin:null;}catch{return null;}
}
async function unique(D,name,query,session){
  const rows=await D.collection(name).find(query,{session}).limit(2).toArray();
  return rows.length===1?rows[0]:null;
}
export async function unlinkGoogleIdentity(D,session,{actor,password,comparePassword,now=new Date()}){
  if(!session?.inTransaction?.()||!['client','pro'].includes(actor?.role)||typeof actor.id!=='string'||
    typeof password!=='string'||!password||Buffer.byteLength(password,'utf8')>72||typeof comparePassword!=='function')deny();
  const u=await unique(D,'users',{id:actor.id},session);
  const tv=u?.tokenVersion??0;
  if(!u||u._id==null||u.email!==actor.email||u.role!==actor.role||(u.status!=null&&u.status!=='active')||
    !Number.isSafeInteger(tv)||tv<0||tv>=Number.MAX_SAFE_INTEGER||tv!==(actor.tokenVersion??0)||
    u.verifiedEmail!==true||typeof u.password!=='string'||!await comparePassword(password,u.password))deny();
  const emailOwner=await unique(D,'users',{email:u.email},session);
  if(!same(emailOwner?._id,u._id))deny();
  const link=await unique(D,'google_auth_identities',{userId:u.id},session);
  if(!link||!same(link.userRecordId,u._id)||link.status!=='linked'||link.revokedAt!==null)deny();
  // A tombstone prevents a stale callback or replacement account reusing the subject.
  const revoked=await D.collection('google_auth_identities').updateOne({_id:link._id,userId:u.id,userRecordId:u._id,status:'linked',revokedAt:null},{$set:{status:'revoked',revokedAt:now,revocationReason:'owner_unlink'}},{session});
  if(revoked.matchedCount!==1)deny();
  const changed=await D.collection('users').updateOne({_id:u._id,id:u.id,email:u.email,role:u.role,status:u.status??null,tokenVersion:u.tokenVersion??null,password:u.password},{$set:{tokenVersion:tv+1}},{session});
  if(changed.matchedCount!==1)deny();
  return true;
}
export function createGoogleUnlinkHandler({getDb,getSessionUser,comparePassword,transaction,clearCookies,env=process.env}){
  const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}});
  return async function POST(req){
    const origin=googleUnlinkConfig(env);
    if(!origin)return reply({error:'Google unlink unavailable'},503);
    if(req.headers.get('origin')!==origin||!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return reply({error:'Forbidden'},403);
    try{
      const b=await readOAuthJson(req);
      if(!b||Object.keys(b).length!==1||typeof b.password!=='string'||!b.password||Buffer.byteLength(b.password,'utf8')>72)return reply({error:'Invalid request'},400);
      const D=await getDb();await assertGoogleAuthIndexes(D);
      const actor=await getSessionUser(req,D);
      if(!actor||!['client','pro'].includes(actor.role))return reply({error:'Forbidden'},403);
      const now=Date.now();
      if(!await reserveOAuthStart(D,now)||!await reserveOAuthStart(D,now,actor.id))return reply({error:'Too many attempts'},429);
      await transaction(D,s=>unlinkGoogleIdentity(D,s,{actor,password:b.password,comparePassword}));
      const r=reply({ok:true,signInRequired:true});
      for(const c of clearCookies())r.headers.append('Set-Cookie',c);
      return r;
    }catch{return reply({error:'Unable to unlink Google account. Confirm your current password and contact verification.'},409);}
  };
}
