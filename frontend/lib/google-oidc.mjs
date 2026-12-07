// Server-only Google OIDC transport. Disabled by default, no import-time I/O.
import {createPublicKey,verify,createHash,randomBytes,timingSafeEqual} from 'node:crypto';
const reject=()=>{throw Error('GOOGLE_OIDC_REJECTED');};
const opaque=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const hash=v=>createHash('sha256').update(v).digest('base64url');
const random=()=>randomBytes(32).toString('base64url');
export const GOOGLE_ISSUER='https://accounts.google.com';
export function googleOidcConfig(env=process.env,purpose='login'){
  if(env.APP_ENV!=='production'||env.NODE_ENV!=='production'||env.GOOGLE_OAUTH_MODE!=='live'||env.GOOGLE_OAUTH_LIVE_APPROVED!=='true')return null;
  if(!['login','link','signup'].includes(purpose))reject();
  const clientId=env.GOOGLE_OAUTH_CLIENT_ID,secret=env.GOOGLE_OAUTH_CLIENT_SECRET;
  if(typeof clientId!=='string'||! /^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)||typeof secret!=='string'||!secret.trim())reject();
  let origin;try{origin=new URL(env.APP_ORIGIN);}catch{reject();}
  if(origin.protocol!=='https:'||origin.origin!==env.APP_ORIGIN||origin.username||origin.password)reject();
  return {clientId,secret,origin:origin.origin,redirectUri:origin.origin+(purpose==='link'?'/api/auth/google/link/callback':purpose==='signup'?'/api/auth/google/signup/callback':'/api/auth/google/callback')};
}
export function createOidcChallenge(){
  const state=random(),nonce=random(),verifier=random(),browserBinding=random();
  return {state,nonce,verifier,browserBinding,challenge:hash(verifier)};
}
export function googleAuthorizationUrl(config,challenge){
  if(!config||!opaque(challenge?.state)||!opaque(challenge?.nonce)||!opaque(challenge?.verifier)||challenge.challenge!==hash(challenge.verifier))reject();
  const u=new URL(GOOGLE_ISSUER+'/o/oauth2/v2/auth');
  for(const [k,v] of Object.entries({client_id:config.clientId,redirect_uri:config.redirectUri,response_type:'code',scope:'openid email profile',state:challenge.state,nonce:challenge.nonce,code_challenge:challenge.challenge,code_challenge_method:'S256',prompt:'select_account',access_type:'online'}))u.searchParams.set(k,v);
  return u.href;
}
function decode(part){
  if(!/^[A-Za-z0-9_-]+$/.test(part))reject();
  const bytes=Buffer.from(part,'base64url');
  if(bytes.toString('base64url')!==part)reject();
  const obj=JSON.parse(bytes.toString('utf8'));
  if(!obj||typeof obj!=='object'||Array.isArray(obj))reject();
  return obj;
}
export function verifyGoogleIdToken(jwt,{keys,clientId,nonce,now=Math.floor(Date.now()/1000)}={}){
  try{
    if(typeof jwt!=='string'||jwt.length>16384||!opaque(nonce)||typeof clientId!=='string'||!clientId||!Number.isSafeInteger(now))reject();
    const p=jwt.split('.');if(p.length!==3||! /^[A-Za-z0-9_-]+$/.test(p[2]))reject();
    const h=decode(p[0]),c=decode(p[1]);
    if(h.alg!=='RS256'||typeof h.kid!=='string'||!h.kid||h.crit!==undefined||h.jku!==undefined||h.jwk!==undefined||h.x5u!==undefined)reject();
    const matches=Array.isArray(keys)?keys.filter(k=>k.kid===h.kid):[];
    if(matches.length!==1)reject();
    const k=matches[0];
    if(k.kty!=='RSA'||(k.use!==undefined&&k.use!=='sig')||(k.alg!==undefined&&k.alg!=='RS256'))reject();
    const key=createPublicKey({key:k,format:'jwk'});
    if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength<2048||!verify('RSA-SHA256',Buffer.from(p[0]+'.'+p[1]),key,Buffer.from(p[2],'base64url')))reject();
    if(![GOOGLE_ISSUER,'accounts.google.com'].includes(c.iss)||c.aud!==clientId||(c.azp!==undefined&&c.azp!==clientId)||
       !Number.isSafeInteger(c.exp)||c.exp<=now||!Number.isSafeInteger(c.iat)||c.iat>now+60||now-c.iat>600||c.exp<=c.iat||
       (c.nbf!==undefined&&(!Number.isSafeInteger(c.nbf)||c.nbf>now))||!opaque(c.nonce)||!timingSafeEqual(Buffer.from(c.nonce),Buffer.from(nonce))||
       typeof c.sub!=='string'||!/^[A-Za-z0-9_-]{1,255}$/.test(c.sub)||c.email_verified!==true||
       typeof c.email!=='string'||c.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email))reject();
    return Object.freeze({issuer:GOOGLE_ISSUER,subject:c.sub,email:c.email.toLowerCase(),emailVerified:true});
  }catch{reject();}
}
async function boundedJson(response){
  if(!response.ok||!response.body)reject();
  const reader=response.body.getReader();let total=0;const chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>131072)reject();chunks.push(Buffer.from(value));}}
  finally{await reader.cancel().catch(()=>{});}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export async function exchangeGoogleCode({code,verifier,nonce,purpose='login',env=process.env,fetchImpl=globalThis.fetch}={}){
  try{
    const cfg=googleOidcConfig(env,purpose);
    if(!cfg||typeof code!=='string'||!code.length||code.length>2048||/[\s\x00-\x1f]/.test(code)||!opaque(verifier)||!opaque(nonce))reject();
    const body=new URLSearchParams({code,client_id:cfg.clientId,client_secret:cfg.secret,redirect_uri:cfg.redirectUri,grant_type:'authorization_code',code_verifier:verifier});
    const tokens=await boundedJson(await fetchImpl('https://oauth2.googleapis.com/token',{method:'POST',body,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(7000)}));
    if(typeof tokens.id_token!=='string')reject();
    const jwks=await boundedJson(await fetchImpl('https://www.googleapis.com/oauth2/v3/certs',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(7000)}));
    return verifyGoogleIdToken(tokens.id_token,{keys:jwks.keys,clientId:cfg.clientId,nonce});
  }catch{reject();}
}
