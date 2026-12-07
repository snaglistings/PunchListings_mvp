// Google Places review adapter. No I/O at import time; live is explicitly gated.
import {isLiveProviderAllowed} from './provider-safety.mjs';
import {reservePlacesAttempt} from './google-places-usage.mjs';

export class PlacesError extends Error {
  constructor(code,status=503){super(code);this.code=code;this.status=status;}
}
const fail=(code,status)=>{throw new PlacesError(code,status);};
export function placesConfig(env=process.env){
  const mode=env.GOOGLE_PLACES_MODE??'disabled';
  if(mode==='mock' && env.APP_ENV==='isolated' && env.CONFIRM_ISOLATED_STAGING==='true'
     && env.GOOGLE_PLACES_ENABLED==='false' && env.GOOGLE_PLACES_LIVE_APPROVED==='false'
     && !env.GOOGLE_PLACES_API_KEY) return {mode:'mock'};
  if(mode!=='live'||env.APP_ENV!=='production'||!isLiveProviderAllowed(env)
     ||env.GOOGLE_PLACES_ENABLED!=='true'||env.GOOGLE_PLACES_LIVE_APPROVED!=='true'
     ||env.GOOGLE_PLACES_KEY_RESTRICTIONS_CONFIRMED!=='true'
     ||!env.GOOGLE_PLACES_API_KEY?.trim()) fail('PLACES_DISABLED');
  return {mode:'live',key:env.GOOGLE_PLACES_API_KEY};
}
export function validatePlaceId(value){
  if(typeof value!=='string'||!/^[-_A-Za-z0-9]{1,512}$/.test(value.trim()))fail('PLACES_INVALID_ID',400);
  return value.trim();
}
export function normalizeReviews(rows){
  if(!Array.isArray(rows)||rows.length>5)fail('PLACES_INVALID_RESPONSE',502);
  return rows.map(r=>{
    if(!r||typeof r.author_name!=='string'||!r.author_name.trim()
       ||r.author_name.length>300||!Number.isInteger(r.rating)||r.rating<1||r.rating>5
       ||(r.text!=null&&(typeof r.text!=='string'||r.text.length>15000)))fail('PLACES_INVALID_RESPONSE',502);
    let photo='';
    if(typeof r.profile_photo_url==='string'&&r.profile_photo_url.length<=2048){
      try{const u=new URL(r.profile_photo_url);if(u.protocol==='https:'&&!u.username&&!u.password)photo=u.href;}catch{}
    }
    return {author_name:r.author_name,rating:r.rating,text:r.text??'',profile_photo_url:photo,
      time_relative:typeof r.relative_time_description==='string'?r.relative_time_description.slice(0,100):''};
  });
}
// Location fixture is intentionally offline; no live lookup contract is qualified.
export function mockPlacesLocation(query,env=process.env){
  if(placesConfig(env).mode!=='mock')fail('PLACES_LOCATION_NOT_QUALIFIED');
  if(typeof query!=='string'||!query.trim()||query.length>256)fail('PLACES_INVALID_QUERY',400);
  return {mocked:true,places:[{id:'synthetic-place-001',name:'Synthetic fixture business',address:'Synthetic test address',latitude:0,longitude:0}]};
}
export async function fetchPlacesReviews(placeId,{env=process.env,fetchImpl=globalThis.fetch,D}={}){
  const id=validatePlaceId(placeId);
  const cfg=placesConfig(env);
  if(cfg.mode==='mock')return {mocked:true,reviews:normalizeReviews([{author_name:'Synthetic test reviewer',rating:4,text:'Synthetic fixture; not a customer review.'}])};
  // A live-capable caller must reserve a durable approved attempt before constructing transport.
  // The existing persistent review import route is held separately pending terms and ownership review.
  if(!D||typeof D.collection!=='function')fail('PLACES_USAGE_UNQUALIFIED');
  try{if(await reservePlacesAttempt(D,env)!==true)fail('PLACES_QUOTA_EXHAUSTED',429);}
  catch(error){if(error instanceof PlacesError)throw error;fail('PLACES_USAGE_UNQUALIFIED');}
  const url=new URL('https://maps.googleapis.com/maps/api/place/details/json');
  url.searchParams.set('place_id',id);
  url.searchParams.set('fields','reviews');
  url.searchParams.set('key',cfg.key);
  try{
    const response=await fetchImpl(url,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(7000)});
    if(!response.ok)fail('PLACES_UNAVAILABLE',502);
    const payload=await response.json();
    if(payload?.status!=='OK'||!payload.result||typeof payload.result!=='object')fail('PLACES_UNAVAILABLE',502);
    return {mocked:false,reviews:normalizeReviews(payload.result.reviews??[])};
  }catch(error){
    if(error instanceof PlacesError)throw error;
    fail('PLACES_UNAVAILABLE',502);
  }
}
