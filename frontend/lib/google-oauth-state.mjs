// Durable state and quota primitives. No collection/index creation at request time.
import {createHash} from 'node:crypto';
import {createOidcChallenge} from './google-oidc.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
const opaque=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const deny=()=>{throw Error('OAUTH_STATE_REJECTED');};
async function reserveOAuth(D,now,accountId,kind){
  if(!Number.isSafeInteger(now)||now<0)deny();
  const window=Math.floor(now/60000),c=D.collection('google_oauth_start_limits');
  if(accountId!==null&&(typeof accountId!=='string'||!accountId||accountId.length>255))deny();
  const key=(kind==='start'?'':'callback:')+(accountId===null?'global':('account:'+hash(accountId)))+':'+window;
  const max=accountId===null?30:5;
  try{await c.updateOne({_id:key},{$setOnInsert:{attempts:0,expiresAt:new Date((window+2)*60000)}},{upsert:true});}
  catch(e){if(e?.code!==11000)throw e;}
  const r=await c.updateOne({_id:key,attempts:{$type:['int','long'],$gte:0,$lt:max}},{$inc:{attempts:1}});
  return r.modifiedCount===1;
}
export function reserveOAuthStart(D,now=Date.now(),accountId=null){return reserveOAuth(D,now,accountId,'start');}
export function reserveOAuthCallback(D,now=Date.now(),accountId=null){return reserveOAuth(D,now,accountId,'callback');}
export async function readOAuthJson(req,maxBytes=8192){
  if(!req.body||!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>8192)deny();
  const reader=req.body.getReader(),chunks=[];let size=0;
  try{
    for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>maxBytes)deny();chunks.push(Buffer.from(r.value));}
  }finally{await reader.cancel().catch(()=>{});}
  const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(!value||typeof value!=='object'||Array.isArray(value))deny();
  return value;
}
export async function createGoogleLoginState(D,{role,now=Date.now()}={}){
  if(!['client','pro'].includes(role)||!Number.isSafeInteger(now)||now<0)deny();
  const challenge=createOidcChallenge();
  await D.collection('google_oauth_states').insertOne({_id:hash(challenge.state),purpose:'login',role,browserHash:hash(challenge.browserBinding),nonce:challenge.nonce,verifier:challenge.verifier,expiresAt:new Date(now+300000)});
  return challenge;
}
export async function consumeGoogleLoginState(D,{state,browserBinding,now=Date.now()}={}){
  if(!opaque(state)||!opaque(browserBinding)||!Number.isSafeInteger(now)||now<0)deny();
  // Driver 6 returns the deleted document; a replay or wrong browser returns null.
  const row=await D.collection('google_oauth_states').findOneAndDelete({_id:hash(state),browserHash:hash(browserBinding),purpose:'login',expiresAt:{$gt:new Date(now)}},{includeResultMetadata:false});
  if(!row||!['client','pro'].includes(row.role)||!opaque(row.nonce)||!opaque(row.verifier))deny();
  return {role:row.role,nonce:row.nonce,verifier:row.verifier};
}
export function readOAuthCookie(req){
  const values=(req.headers.get('cookie')||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('__Host-pl_google_state='));
  if(values.length!==1)return null;
  const value=values[0].slice('__Host-pl_google_state='.length);
  return opaque(value)?value:null;
}
export function oauthCookie(binding=''){
  if(binding&&!opaque(binding))deny();
  return '__Host-pl_google_state='+binding+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+(binding?'300':'0');
}
