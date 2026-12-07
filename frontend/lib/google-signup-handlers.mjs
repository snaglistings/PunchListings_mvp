// Google registration endpoints: separately approved and always transactional.
import {createHash,randomBytes} from 'node:crypto';
import {googleOidcConfig,createOidcChallenge,googleAuthorizationUrl,exchangeGoogleCode} from './google-oidc.mjs';
import {assertGoogleAuthIndexes} from './google-auth-schema.mjs';
import {reserveOAuthStart,reserveOAuthCallback,readOAuthJson,readOAuthCookie,oauthCookie} from './google-oauth-state.mjs';
import {googleRegistrationInput,registrationPolicies,assertGoogleRegistrationIndexes,registerGoogleAccount,recoverGoogleRegistrationReferral} from './google-registration.mjs';
import {acceptancePatch} from './legal-policies.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
const opaque=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const deny=()=>{throw Error('GOOGLE_SIGNUP_REJECTED');};
export function googleSignupConfig(env=process.env){
  if(env.GOOGLE_OAUTH_SIGNUP_APPROVED!=='true'||env.GOOGLE_OAUTH_LOGIN_APPROVED!=='true'||env.GOOGLE_OAUTH_STORAGE_QUALIFIED!=='true'||env.GOOGLE_OAUTH_REGISTRATION_QUALIFIED!=='true')return null;
  return googleOidcConfig(env,'signup');
}
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'};
const json=(body,status=200)=>Response.json(body,{status,headers});
export function createGoogleSignupHandlers({getDb,getSessionUser,hashPassword,transaction,locationForZip,redeem,issueCookies,env=process.env,exchange=exchangeGoogleCode}){
  async function start(req){
    try{
      const cfg=googleSignupConfig(env);if(!cfg)return json({error:'Google signup unavailable'},503);
      if(req.headers.get('origin')!==cfg.origin||!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return json({error:'Google signup rejected'},403);
      const input=googleRegistrationInput(await readOAuthJson(req));
      const D=await getDb();await assertGoogleAuthIndexes(D);await assertGoogleRegistrationIndexes(D);
      if(await getSessionUser(req,D))return json({error:'Sign out first'},409);
      if(!await reserveOAuthStart(D))return json({error:'Too many attempts'},429);
      if(!acceptancePatch(input.agreements,await registrationPolicies(D)))return json({error:'Review and accept all three current policies before registering',code:'POLICY_ACCEPTANCE_REQUIRED'},409);
      const c=createOidcChallenge();
      await D.collection('google_oauth_states').insertOne({_id:hash(c.state),purpose:'signup',role:input.role,input,browserHash:hash(c.browserBinding),nonce:c.nonce,verifier:c.verifier,expiresAt:new Date(Date.now()+300000)});
      const r=json({authorizationUrl:googleAuthorizationUrl(cfg,c)});r.headers.append('Set-Cookie',oauthCookie(c.browserBinding));return r;
    }catch{return json({error:'Google signup unavailable'},503);}
  }
  async function callback(req){
    let cfg;try{cfg=googleSignupConfig(env);}catch{}
    if(!cfg)return json({error:'Google signup unavailable'},503);
    const redirect=(path,cookies=[])=>{const r=new Response(null,{status:303,headers:{...headers,Location:cfg.origin+path}});r.headers.append('Set-Cookie',oauthCookie());for(const cookie of cookies)r.headers.append('Set-Cookie',cookie);return r;};
    try{
      const u=new URL(req.url),p=u.searchParams,binding=readOAuthCookie(req),state=p.get('state');
      if(u.origin!==cfg.origin||u.pathname!=='/api/auth/google/signup/callback'||p.getAll('state').length!==1||p.getAll('code').length!==1||p.has('error')||!opaque(binding)||!opaque(state))deny();
      const D=await getDb();await assertGoogleAuthIndexes(D);await assertGoogleRegistrationIndexes(D);
      if(await getSessionUser(req,D))deny();
      const s=await D.collection('google_oauth_states').findOneAndDelete({_id:hash(state),purpose:'signup',browserHash:hash(binding),expiresAt:{$gt:new Date()}},{includeResultMetadata:false});
      if(!s||!opaque(s.nonce)||!opaque(s.verifier)||s.role!==s.input?.role)deny();
      const input=googleRegistrationInput(s.input);
      if(!await reserveOAuthCallback(D))deny();
      const identity=await exchange({purpose:'signup',code:p.get('code'),nonce:s.nonce,verifier:s.verifier,env});
      // Unknown random password; existing reset flow may subsequently set a real password.
      const passwordHash=await hashPassword(randomBytes(32).toString('base64url'));
      const user=await transaction(D,session=>registerGoogleAccount(D,session,{input,identity,passwordHash,location:locationForZip(input.zip)}));
      if(!user?.id||user.role!==input.role||user.email!==identity.email)deny();
      if(input.referralCode){
        // Preserve committed recovery intent if referral is temporarily unavailable.
        await recoverGoogleRegistrationReferral(D,user.id,redeem).catch(()=>{});
      }
      const cookies=issueCookies(user);if(!Array.isArray(cookies)||cookies.length!==2)deny();
      return redirect('/auth/google/complete',cookies);
    }catch{return redirect('/auth/google/signup/result');}
  }
  return {start,callback};
}
