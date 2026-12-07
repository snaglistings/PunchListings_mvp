// Public business link only: no provider requests, review copies or token disclosure.
import {googleReviewsSourceLink} from './google-business-association.mjs';
const sameId=(a,b)=>a!=null&&b!=null&&(a===b||(typeof a.equals==='function'&&a.equals(b)));
const validId=v=>typeof v==='string'&&v.length<=512&&v.trim()===v&&/^[A-Za-z0-9_-]+$/.test(v);
export function googleBusinessLinkEnabled(env=process.env){
  return env.APP_ENV==='production'&&env.GOOGLE_BUSINESS_OAUTH_LIVE_APPROVED==='true'&&env.GOOGLE_BUSINESS_PUBLIC_LINK_APPROVED==='true'&&env.GOOGLE_BUSINESS_STORAGE_QUALIFIED==='true';
}
async function unique(D,collection,filter,projection){
  const rows=await D.collection(collection).find(filter,{projection}).limit(2).toArray();
  return rows.length===1?rows[0]:null;
}
export async function loadPublicGoogleBusinessLink(D,profileId,env=process.env,now=Date.now()){
  if(!googleBusinessLinkEnabled(env)||!validId(profileId))return null;
  const pro=await unique(D,'pro_profiles',{id:profileId},{id:1,userId:1});
  if(pro?.id!==profileId||!validId(pro.userId))return null;
  const owner=await unique(D,'users',{id:pro.userId},{id:1,role:1,status:1,tokenVersion:1});
  if(owner?.id!==pro.userId||owner.role!=='pro'||(owner.status!=null&&owner.status!=='active'))return null;
  const record=await unique(D,'google_business_associations',{profileId},{source:1,status:1,profileId:1,userId:1,placeId:1,locationName:1,ownerAuthorizationConfirmed:1,verifiedAt:1,expiresAt:1,revokedAt:1,publicDisplayApproved:1,ownerTokenVersion:1,userRecordId:1,profileRecordId:1});
  if(!record||!sameId(record.userRecordId,owner._id)||!sameId(record.profileRecordId,pro._id)||record.publicDisplayApproved!==true||!Number.isSafeInteger(record.ownerTokenVersion)||record.ownerTokenVersion<0||record.ownerTokenVersion!==(owner.tokenVersion??0))return null;
  return googleReviewsSourceLink(record,{profileId,userId:pro.userId,placeId:record.placeId,now});
}
// Client-side defense in depth: only an exact Google Maps business URL can be rendered.
export function safeGoogleBusinessHref(link){
  if(link?.source!=='Google Maps'||typeof link.url!=='string'||link.url.length>1024)return null;
  try{
    const url=new URL(link.url);
    const id=url.searchParams.get('query_place_id');
    if(!validId(id))return null;
    const expected=new URL('https://www.google.com/maps/search/');
    expected.searchParams.set('api','1');expected.searchParams.set('query','Business');expected.searchParams.set('query_place_id',id);
    return link.url===expected.href?expected.href:null;
  }catch{return null;}
}
