import {googleOidcConfig,googleAuthorizationUrl,exchangeGoogleCode} from './google-oidc.mjs';
import {reserveOAuthStart,reserveOAuthCallback,readOAuthJson,createGoogleLoginState,consumeGoogleLoginState,readOAuthCookie,oauthCookie} from './google-oauth-state.mjs';
import {assertGoogleAuthIndexes} from './google-auth-schema.mjs';
import {resolveLinkedGoogleAccount} from './google-linked-account.mjs';
export function googleLoginConfig(env=process.env){
  if(env.GOOGLE_OAUTH_LOGIN_APPROVED!=='true'||env.GOOGLE_OAUTH_STORAGE_QUALIFIED!=='true')return null;
  return googleOidcConfig(env);
}
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'};
const json=(body,status=200)=>Response.json(body,{status,headers});
export function createGoogleLoginHandlers({getDb,getSessionUser,issueCookies,env=process.env,exchange=exchangeGoogleCode}){
  async function start(req){
    try{
      const cfg=googleLoginConfig(env);
      if(!cfg)return json({error:'Google sign-in unavailable'},503);
      if(req.headers.get('origin')!==cfg.origin||!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return json({error:'Google sign-in rejected'},403);
      const body=await readOAuthJson(req);
      if(!['client','pro'].includes(body?.role)||Object.keys(body).length!==1)return json({error:'Google sign-in rejected'},400);
      const D=await getDb();
      await assertGoogleAuthIndexes(D);
      if(await getSessionUser(req,D))return json({error:'Sign out before switching accounts'},409);
      if(!await reserveOAuthStart(D))return json({error:'Too many sign-in attempts'},429);
      const challenge=await createGoogleLoginState(D,{role:body.role});
      const response=json({authorizationUrl:googleAuthorizationUrl(cfg,challenge)});
      response.headers.append('Set-Cookie',oauthCookie(challenge.browserBinding));
      return response;
    }catch{return json({error:'Google sign-in unavailable'},503);}
  }
  async function callback(req){
    let cfg;
    try{cfg=googleLoginConfig(env);}catch{}
    if(!cfg)return json({error:'Google sign-in unavailable'},503);
    const redirect=(path,cookies=[])=>{
      const response=new Response(null,{status:303,headers:{...headers,Location:cfg.origin+path}});
      response.headers.append('Set-Cookie',oauthCookie());
      for(const cookie of cookies)response.headers.append('Set-Cookie',cookie);
      return response;
    };
    try{
      const u=new URL(req.url),params=u.searchParams;
      if(u.origin!==cfg.origin||u.pathname!=='/api/auth/google/callback'||params.getAll('state').length!==1||params.getAll('code').length!==1||params.has('error'))throw Error();
      const binding=readOAuthCookie(req);
      if(!binding)throw Error();
      const D=await getDb();
      await assertGoogleAuthIndexes(D);
      if(await getSessionUser(req,D))throw Error();
      const state=await consumeGoogleLoginState(D,{state:params.get('state'),browserBinding:binding});
      if(!await reserveOAuthCallback(D))throw Error();
      const identity=await exchange({code:params.get('code'),verifier:state.verifier,nonce:state.nonce,env});
      const user=await resolveLinkedGoogleAccount(D,identity,state.role);
      const cookies=issueCookies(user);
      if(!Array.isArray(cookies)||cookies.length!==2)throw Error();
      return redirect('/auth/google/complete',cookies);
    }catch{return redirect('/login?google=unavailable');}
  }
  return {start,callback};
}
