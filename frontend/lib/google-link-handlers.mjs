// Explicit linking only; authenticated session + current password + independent Google exchange.
import {createHash} from 'node:crypto';
import {googleOidcConfig,createOidcChallenge,googleAuthorizationUrl,exchangeGoogleCode} from './google-oidc.mjs';
import {googleIdentityKey} from './google-linked-account.mjs';
import {assertGoogleAuthIndexes} from './google-auth-schema.mjs';
import {reserveOAuthStart,reserveOAuthCallback,readOAuthJson,oauthCookie,readOAuthCookie} from './google-oauth-state.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
const opaque=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const sameId=(a,b)=>a!=null&&b!=null&&(a===b||(typeof a.equals==='function'&&a.equals(b)));
const deny=()=>{throw Error('GOOGLE_LINK_REJECTED');};
export function googleLinkConfig(env=process.env){
  if(env.GOOGLE_OAUTH_LINK_APPROVED!=='true'||env.GOOGLE_OAUTH_STORAGE_QUALIFIED!=='true')return null;
  return googleOidcConfig(env,'link');
}
async function unique(D,name,q){
  const rows=await D.collection(name).find(q).limit(2).toArray();
  return rows.length===1?rows[0]:null;
}
async function currentAccount(D,actor){
  if(!actor||!['client','pro'].includes(actor.role)||typeof actor.id!=='string')deny();
  const u=await unique(D,'users',{id:actor.id});
  if(!u||u._id==null||u.email!==actor.email||u.role!==actor.role||(u.status!=null&&u.status!=='active')||
    !Number.isSafeInteger(u.tokenVersion??0)||(u.tokenVersion??0)!==(actor.tokenVersion??0)||u.verifiedEmail!==true)deny();
  const emailOwner=await unique(D,'users',{email:u.email});
  if(!sameId(emailOwner?._id,u._id))deny();
  return u;
}
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'};
const json=(body,status=200)=>Response.json(body,{status,headers});
export function createGoogleLinkHandlers({getDb,getSessionUser,comparePassword,env=process.env,exchange=exchangeGoogleCode}){
  async function start(req){
    try{
      const cfg=googleLinkConfig(env);
      if(!cfg)return json({error:'Google linking unavailable'},503);
      if(req.headers.get('origin')!==cfg.origin||!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return json({error:'Google linking rejected'},403);
      const b=await readOAuthJson(req);
      if(typeof b?.password!=='string'||b.password.length<1||Buffer.byteLength(b.password,'utf8')>72||Object.keys(b).length!==1)return json({error:'Google linking rejected'},400);
      const D=await getDb();await assertGoogleAuthIndexes(D);
      const actor=await getSessionUser(req,D),u=await currentAccount(D,actor);
      const now=Date.now();
      if(!await reserveOAuthStart(D,now)||!await reserveOAuthStart(D,now,u.id))return json({error:'Too many attempts'},429);
      if(typeof u.password!=='string'||!await comparePassword(b.password,u.password))return json({error:'Google linking rejected'},401);
      const c=createOidcChallenge();
      await D.collection('google_oauth_states').insertOne({_id:hash(c.state),purpose:'link',role:u.role,userId:u.id,userRecordId:u._id,tokenVersion:u.tokenVersion??0,email:u.email,browserHash:hash(c.browserBinding),nonce:c.nonce,verifier:c.verifier,expiresAt:new Date(now+300000)});
      const r=json({authorizationUrl:googleAuthorizationUrl(cfg,c)});r.headers.append('Set-Cookie',oauthCookie(c.browserBinding));return r;
    }catch{return json({error:'Google linking unavailable'},503);}
  }
  async function callback(req){
    let cfg;try{cfg=googleLinkConfig(env);}catch{}
    if(!cfg)return json({error:'Google linking unavailable'},503);
    const redirect=(path)=>new Response(null,{status:303,headers:{...headers,Location:cfg.origin+path,'Set-Cookie':oauthCookie()}});
    try{
      const url=new URL(req.url),p=url.searchParams,binding=readOAuthCookie(req),state=p.get('state');
      if(url.origin!==cfg.origin||url.pathname!=='/api/auth/google/link/callback'||p.getAll('state').length!==1||p.getAll('code').length!==1||p.has('error')||!opaque(binding)||!opaque(state))deny();
      const D=await getDb();await assertGoogleAuthIndexes(D);
      const actor=await getSessionUser(req,D),u=await currentAccount(D,actor);
      const s=await D.collection('google_oauth_states').findOneAndDelete({_id:hash(state),purpose:'link',browserHash:hash(binding),userId:u.id,userRecordId:u._id,tokenVersion:u.tokenVersion??0,email:u.email,role:u.role,expiresAt:{$gt:new Date()}},{includeResultMetadata:false});
      if(!s||!opaque(s.nonce)||!opaque(s.verifier))deny();
      const callbackAt=Date.now();if(!await reserveOAuthCallback(D,callbackAt)||!await reserveOAuthCallback(D,callbackAt,u.id))deny();
      const identity=await exchange({purpose:'link',code:p.get('code'),nonce:s.nonce,verifier:s.verifier,env});
      if(identity.email!==u.email)deny();
      const latest=await currentAccount(D,await getSessionUser(req,D));
      if(!sameId(latest._id,u._id)||latest.id!==u.id||(latest.tokenVersion??0)!==s.tokenVersion||latest.email!==s.email)deny();
      // A password reset invalidates old links. Fresh reauthentication may renew only
      // the exact same unrevoked identity and account document, never reassign it.
      const identities=D.collection('google_auth_identities'),key=googleIdentityKey(identity);
      const existing=await identities.findOne({_id:key});
      if(existing){
        if(existing.issuer!==identity.issuer||existing.subject!==identity.subject||existing.userId!==u.id||
          !sameId(existing.userRecordId,u._id)||existing.status!=='linked'||existing.revokedAt!==null||
          !Number.isSafeInteger(existing.accountTokenVersion)||existing.accountTokenVersion<0||existing.accountTokenVersion>s.tokenVersion)deny();
        const result=await identities.updateOne({_id:key,userId:u.id,userRecordId:u._id,status:'linked',revokedAt:null,accountTokenVersion:existing.accountTokenVersion},
          {$set:{accountTokenVersion:s.tokenVersion,reauthenticatedAt:new Date()}});
        if(result.matchedCount!==1)deny();
      }else await identities.insertOne({_id:key,issuer:identity.issuer,subject:identity.subject,userId:u.id,userRecordId:u._id,accountTokenVersion:s.tokenVersion,status:'linked',revokedAt:null,linkedAt:new Date()});
      return redirect(u.role==='pro'?'/pro/dashboard?google=linked':'/client/dashboard?google=linked');
    }catch{return redirect('/auth/google/link/result');}
  }
  return {start,callback};
}
