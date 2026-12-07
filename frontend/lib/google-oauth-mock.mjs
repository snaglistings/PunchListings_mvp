// Isolated OAuth/OIDC qualification only. No HTTP transport, real sessions or live credentials.
import {randomBytes,createHash,randomUUID,timingSafeEqual} from 'node:crypto';
const token=()=>randomBytes(32).toString('base64url');
const hash=v=>createHash('sha256').update(v).digest('base64url');
const opaque=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const id=v=>typeof v==='string'&&v.length<=128&&v.trim()===v&&/^[A-Za-z0-9_-]+$/.test(v);
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(hash(a)),Buffer.from(hash(b)));
const deny=()=>{throw Error('OAUTH_MOCK_REJECTED');};
const roles=['client','pro'];
const scopes={login:'openid email profile',signup:'openid email profile',business:'https://www.googleapis.com/auth/business.manage'};
export function mockOAuthAllowed(env){
  return env?.APP_ENV==='isolated'&&env.CONFIRM_ISOLATED_STAGING==='true'&&env.GOOGLE_OAUTH_MODE==='mock'&&env.GOOGLE_OAUTH_LIVE_APPROVED==='false'&&
    !['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','GOOGLE_PLACES_API_KEY','GROQ_API_KEY'].some(k=>env[k]);
}
function guard(env){if(!mockOAuthAllowed(env))deny();}
function binding(ctx,purpose,role){
  if(!opaque(ctx?.browserBinding)||!roles.includes(role))deny();
  if(purpose==='business'){
    const a=ctx.actor;
    if(role!=='pro'||a?.role!=='pro'||a.status!=='active'||!id(a.userId)||!id(a.profileId)||!Number.isSafeInteger(a.tokenVersion)||a.tokenVersion<0)deny();
    return {browserHash:hash(ctx.browserBinding),userId:a.userId,profileId:a.profileId,tokenVersion:a.tokenVersion};
  }
  if(ctx.actor!=null)deny();
  return {browserHash:hash(ctx.browserBinding),userId:null,profileId:null,tokenVersion:null};
}
// Private state/code/account/association maps; process-local fixture storage only.
export function createMockOAuthHarness({env,now=Date.now,policies,associationStore=new Map()}={}){
  guard(env);
  const states=new Map(),codes=new Map(),accounts=new Map(),emails=new Map(),associations=associationStore;
  if(typeof associations?.get!=='function'||typeof associations?.set!=='function')deny();
  const required=Object.freeze({...policies});
  if(Object.keys(required).length!==3||Object.values(required).some(v=>typeof v!=='string'||!v))deny();
  const current=()=>{guard(env);const t=now();if(!Number.isSafeInteger(t)||t<0)deny();return t;};
  function start({purpose,role,context,agreements,placeId}){
    const t=current();if(!Object.hasOwn(scopes,purpose))deny();
    const bound=binding(context,purpose,role);
    if(purpose==='signup'&&(!agreements||Object.keys(agreements).length!==3||!Object.entries(required).every(([k,v])=>agreements[k]===v)))deny();
    if(purpose==='business'&&!id(placeId))deny();
    const state=token(),nonce=token(),verifier=token();
    states.set(hash(state),{purpose,role,bound,nonce,verifier,expiresAt:t+300000,placeId,associationRevision:purpose==='business'?(associations.get(bound.profileId)?.revision??null):null,agreements:purpose==='signup'?{...required}:null});
    return {state,nonce,challenge:hash(verifier),scope:scopes[purpose],mocked:true};
  }
  // Synthetic provider only: no actual Google tokens are accepted or generated.
  function authorize(request,fixture){
    const t=current();
    if(!opaque(request?.state)||!opaque(request?.nonce)||!opaque(request?.challenge))deny();
    const s=states.get(hash(request.state));
    if(!s||s.expiresAt<=t||!equal(s.nonce,request.nonce)||!equal(hash(s.verifier),request.challenge)||request.scope!==scopes[s.purpose])deny();
    const code=token();
    codes.set(hash(code),{stateHash:hash(request.state),challenge:request.challenge,expiresAt:t+60000,claims:structuredClone(fixture)});
    return {state:request.state,code};
  }
  function callback({state,code,context,purpose,role}){
    const t=current();if(!opaque(state)||!opaque(code))deny();
    const key=hash(state),s=states.get(key);
    if(!s||s.expiresAt<=t||s.purpose!==purpose||s.role!==role)deny();
    const bound=binding(context,purpose,role);
    if(!equal(bound.browserHash,s.bound.browserHash)||bound.userId!==s.bound.userId||bound.profileId!==s.bound.profileId||bound.tokenVersion!==s.bound.tokenVersion)deny();
    // Consume before exchange, including failed exchanges. No asynchronous gap.
    states.delete(key);
    const ck=hash(code),grant=codes.get(ck);codes.delete(ck);
    if(!grant||grant.expiresAt<=t||grant.stateHash!==key||!equal(grant.challenge,hash(s.verifier)))deny();
    const c=grant.claims;
    if(!c||c.iss!=='mock-google.invalid'||c.aud!=='punchlistings-mock'||!id(c.sub)||!equal(c.nonce,s.nonce)||!Number.isSafeInteger(c.exp)||c.exp<=t||c.exp>t+300000)deny();
    if(purpose==='business'){
      if(c.scope!==scopes.business||!Array.isArray(c.locations)||(associations.get(bound.profileId)?.revision??null)!==s.associationRevision)deny();
      const matches=c.locations.filter(x=>x?.placeId===s.placeId&&x.verified===true&&['OWNER','PRIMARY_OWNER'].includes(x.role)&&typeof x.name==='string'&&/^locations\/[0-9]+$/.test(x.name));
      if(matches.length!==1)deny();
      const record={source:'mock-google-business-profile-oauth',status:'synthetic-verified',profileId:bound.profileId,userId:bound.userId,placeId:s.placeId,locationName:matches[0].name,verifiedAt:t,expiresAt:t+86400000,revokedAt:null,revision:randomUUID()};
      associations.set(bound.profileId,record);
      return {mocked:true,association:structuredClone(record),realSessionIssued:false};
    }
    if(c.scope!==scopes.login||c.email_verified!==true||typeof c.email!=='string'||c.email.length>254||!/^[^\s@]+@[^\s@]+\.invalid$/i.test(c.email))deny();
    const email=c.email.toLowerCase(),subject=c.iss+':'+c.sub;
    let account=accounts.get(subject);
    if(account){
      if(account.status!=='active'||account.role!==role||account.email!==email||purpose!=='login')deny();
    }else{
      if(purpose!=='signup'||emails.has(email))deny();
      account={id:randomUUID(),email,role,status:'active',agreements:s.agreements,subject,synthetic:true};
      accounts.set(subject,account);emails.set(email,subject);
    }
    return {mocked:true,account:structuredClone(account),realSessionIssued:false};
  }
  function revokeAssociation(context){
    const t=current(),b=binding(context,'business','pro'),r=associations.get(b.profileId);
    if(!r||r.userId!==b.userId||r.revokedAt!==null)deny();
    r.revokedAt=t;r.status='revoked';r.revision=randomUUID();associations.set(b.profileId,r);
    return true;
  }
  function readAssociation(context){
    const t=current(),b=binding(context,'business','pro'),r=associations.get(b.profileId);
    return r&&r.userId===b.userId&&r.revokedAt===null&&r.expiresAt>t?structuredClone(r):null;
  }
  return {start,authorize,callback,revokeAssociation,readAssociation};
}
