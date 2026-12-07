// Separate Business Profile OAuth client. No user-login credentials or persisted tokens.
import {createHash} from 'node:crypto';
import {googleBusinessStorageApproved} from './google-business-repository.mjs';
export const BUSINESS_SCOPE='https://www.googleapis.com/auth/business.manage';
const deny=()=>{throw Error('GOOGLE_BUSINESS_PROVIDER_REJECTED');};
const opaque=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const place=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,255}$/.test(v);
export function googleBusinessConfig(env=process.env){
  if(env.NODE_ENV!=='production'||!googleBusinessStorageApproved(env)||env.GOOGLE_BUSINESS_CONNECT_APPROVED!=='true')return null;
  const clientId=env.GOOGLE_BUSINESS_CLIENT_ID,secret=env.GOOGLE_BUSINESS_CLIENT_SECRET;
  if(typeof clientId!=='string'||!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)||clientId===env.GOOGLE_OAUTH_CLIENT_ID||
    typeof secret!=='string'||!secret.trim()||secret===env.GOOGLE_OAUTH_CLIENT_SECRET)deny();
  let origin;try{origin=new URL(env.APP_ORIGIN);}catch{deny();}
  if(origin.protocol!=='https:'||origin.origin!==env.APP_ORIGIN)deny();
  return {clientId,secret,origin:origin.origin,redirectUri:origin.origin+'/api/auth/google/business/callback'};
}
export function googleBusinessAuthorizationUrl(cfg,c){
  if(!cfg||!opaque(c?.state)||!opaque(c?.verifier)||c.challenge!==createHash('sha256').update(c.verifier).digest('base64url'))deny();
  const u=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  for(const [k,v] of Object.entries({client_id:cfg.clientId,redirect_uri:cfg.redirectUri,response_type:'code',scope:BUSINESS_SCOPE,state:c.state,code_challenge:c.challenge,code_challenge_method:'S256',prompt:'consent select_account',access_type:'online'}))u.searchParams.set(k,v);
  return u.href;
}
async function json(res){
  if(!res.ok||!res.body)deny();
  const reader=res.body.getReader(),chunks=[];let total=0;
  try{for(;;){const r=await reader.read();if(r.done)break;total+=r.value.length;if(total>262144)deny();chunks.push(Buffer.from(r.value));}}
  finally{await reader.cancel().catch(()=>{});}
  const result=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(!result||typeof result!=='object'||Array.isArray(result))deny();
  return result;
}
const options=()=>({redirect:'error',cache:'no-store',signal:AbortSignal.timeout(7000)});
async function pages(base,field,headers,fetchImpl){
  const rows=[],seen=new Set();let next=null;
  for(let i=0;i<5;i++){
    const u=new URL(base);
    if(next)u.searchParams.set('pageToken',next);
    const data=await json(await fetchImpl(u.href,{...options(),headers}));
    if(data[field]!==undefined&&!Array.isArray(data[field]))deny();
    rows.push(...(data[field]||[]));
    if(rows.length>500)deny();
    next=data.nextPageToken;
    if(next===undefined||next==='')return rows;
    if(typeof next!=='string'||next.length>2048||seen.has(next))deny();seen.add(next);
  }
  deny(); // Never accept a partial listing.
}
export async function verifyGoogleBusinessOwnership({code,verifier,placeId,env=process.env,fetchImpl=globalThis.fetch}={}){
  try{
    const cfg=googleBusinessConfig(env);
    if(!cfg||!place(placeId)||!opaque(verifier)||typeof code!=='string'||!code||code.length>2048||/[\s\x00-\x1f]/.test(code))deny();
    const body=new URLSearchParams({code,client_id:cfg.clientId,client_secret:cfg.secret,redirect_uri:cfg.redirectUri,grant_type:'authorization_code',code_verifier:verifier});
    const token=await json(await fetchImpl('https://oauth2.googleapis.com/token',{...options(),method:'POST',body}));
    if(typeof token.access_token!=='string'||!/^[\x21-\x7e]{1,4096}$/.test(token.access_token)||token.token_type?.toLowerCase()!=='bearer'||
      typeof token.scope!=='string'||!token.scope.split(/\s+/).includes(BUSINESS_SCOPE))deny();
    const headers={Authorization:'Bearer '+token.access_token};
    const accounts=await pages('https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20','accounts',headers,fetchImpl);
    // Conservative MVP: direct personal-account ownership only. Group or manager
    // access is not sufficient to establish ownership of an individual location.
    const owned=accounts.filter(a=>a?.type==='PERSONAL'&&['OWNER','PRIMARY_OWNER'].includes(a.role)&&/^accounts\/[0-9]+$/.test(a.name));
    if(owned.length!==1)deny();
    const a=owned[0],locations=await pages('https://mybusinessbusinessinformation.googleapis.com/v1/'+a.name+'/locations?pageSize=100&readMask=name%2Cmetadata','locations',headers,fetchImpl);
    const matches=locations.filter(l=>l?.metadata?.placeId===placeId);
    if(matches.length!==1||!/^locations\/[0-9]+$/.test(matches[0].name))deny();
    const locationName=matches[0].name;
    const verification=await json(await fetchImpl('https://mybusinessverifications.googleapis.com/v1/'+locationName+'/VoiceOfMerchantState',{...options(),headers}));
    if(verification.hasVoiceOfMerchant!==true||verification.hasBusinessAuthority!==true)deny();
    return {source:'google-business-profile-api',placeId,locationName,role:a.role,verified:true};
  }catch{deny();}
}
