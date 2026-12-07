// OAuth state is bound to the exact professional, profile, version, and publication consent.
import {createHash} from 'node:crypto';
import {createOidcChallenge} from './google-oidc.mjs';
import {googleBusinessConfig,googleBusinessAuthorizationUrl,verifyGoogleBusinessOwnership} from './google-business-provider.mjs';
import {businessAssociationContext,persistGoogleBusinessAssociation} from './google-business-repository.mjs';
import {assertGoogleAuthIndexes} from './google-auth-schema.mjs';
import {reserveOAuthStart,reserveOAuthCallback,readOAuthJson,readOAuthCookie,oauthCookie} from './google-oauth-state.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
const opaque=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const valid=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,255}$/.test(v);
const deny=()=>{throw Error('GOOGLE_BUSINESS_CALLBACK_REJECTED');};
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'};
const json=(body,status=200)=>Response.json(body,{status,headers});
export function createBusinessOAuthHandlers({getDb,getSessionUser,env=process.env,verify=verifyGoogleBusinessOwnership}){
  async function start(req){
    try{
      const cfg=googleBusinessConfig(env);if(!cfg)return json({error:'Business authorization unavailable'},503);
      if(req.headers.get('origin')!==cfg.origin||!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return json({error:'Forbidden'},403);
      const b=await readOAuthJson(req);
      if(!b||Object.keys(b).length!==3||!valid(b.profileId)||!valid(b.placeId)||typeof b.publicDisplayApproved!=='boolean')return json({error:'Invalid request'},400);
      const D=await getDb();await assertGoogleAuthIndexes(D);
      const actor=await getSessionUser(req,D);
      if(actor?.role!=='pro')return json({error:'Forbidden'},403);
      const {user,profile,record}=await businessAssociationContext(D,actor,b.profileId,env);
      const now=Date.now();
      if(!await reserveOAuthStart(D,now)||!await reserveOAuthStart(D,now,user.id))return json({error:'Too many attempts'},429);
      const c=createOidcChallenge();
      await D.collection('google_oauth_states').insertOne({_id:hash(c.state),purpose:'business',role:'pro',userId:user.id,userRecordId:user._id,profileId:profile.id,profileRecordId:profile._id,tokenVersion:user.tokenVersion??0,email:user.email,placeId:b.placeId,publicDisplayApproved:b.publicDisplayApproved,expectedRevision:record?.revision??null,browserHash:hash(c.browserBinding),verifier:c.verifier,expiresAt:new Date(now+300000)});
      const r=json({authorizationUrl:googleBusinessAuthorizationUrl(cfg,c)});r.headers.append('Set-Cookie',oauthCookie(c.browserBinding));return r;
    }catch{return json({error:'Business authorization unavailable'},503);}
  }
  async function callback(req){
    let cfg;try{cfg=googleBusinessConfig(env);}catch{}
    if(!cfg)return json({error:'Business authorization unavailable'},503);
    const redirect=path=>new Response(null,{status:303,headers:{...headers,Location:cfg.origin+path,'Set-Cookie':oauthCookie()}});
    try{
      const url=new URL(req.url),p=url.searchParams,state=p.get('state'),binding=readOAuthCookie(req);
      if(url.origin!==cfg.origin||url.pathname!=='/api/auth/google/business/callback'||p.getAll('state').length!==1||p.getAll('code').length!==1||p.has('error')||!opaque(state)||!opaque(binding))deny();
      const D=await getDb();await assertGoogleAuthIndexes(D);
      const actor=await getSessionUser(req,D);
      if(actor?.role!=='pro'||!valid(actor.id))deny();
      const rows=await D.collection('pro_profiles').find({userId:actor.id}).limit(2).toArray();
      if(rows.length!==1||!valid(rows[0].id))deny();
      const {user,profile}=await businessAssociationContext(D,actor,rows[0].id,env);
      const s=await D.collection('google_oauth_states').findOneAndDelete({_id:hash(state),purpose:'business',role:'pro',browserHash:hash(binding),userId:user.id,userRecordId:user._id,profileId:profile.id,profileRecordId:profile._id,tokenVersion:user.tokenVersion??0,email:user.email,expiresAt:{$gt:new Date()}},{includeResultMetadata:false});
      if(!s||!opaque(s.verifier)||!valid(s.placeId)||typeof s.publicDisplayApproved!=='boolean')deny();
      const callbackAt=Date.now();if(!await reserveOAuthCallback(D,callbackAt)||!await reserveOAuthCallback(D,callbackAt,user.id))deny();
      await persistGoogleBusinessAssociation(D,{actor,profileId:profile.id,placeId:s.placeId,expectedRevision:s.expectedRevision,publicDisplayApproved:s.publicDisplayApproved,env,
        verifyOwnership:()=>verify({code:p.get('code'),verifier:s.verifier,placeId:s.placeId,env})});
      return redirect('/pro/dashboard?googleBusiness=connected');
    }catch{return redirect('/pro/dashboard?googleBusiness=unavailable');}
  }
  return {start,callback};
}
