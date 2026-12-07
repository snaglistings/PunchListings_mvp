// Server-side approval gate for a future OAuth-backed association. Never accept request-body proof.
export function verifiedBusinessAssociation(record,{profileId,userId,placeId,now=Date.now()}={}){
  const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,512}$/.test(v);
  if(!record||record.source!=='google-business-profile-oauth'||record.status!=='verified'
     ||!validId(profileId)||!validId(userId)||!validId(placeId)
     ||record.profileId!==profileId||record.userId!==userId||record.placeId!==placeId
     ||record.revokedAt!=null||record.ownerAuthorizationConfirmed!==true
     ||typeof record.locationName!=='string'||!/^locations\/[0-9]+$/.test(record.locationName)
     ||!Number.isSafeInteger(record.verifiedAt)||!Number.isSafeInteger(record.expiresAt)
     ||record.verifiedAt>now||record.expiresAt<=now||record.expiresAt-record.verifiedAt>86400000)
    return null;
  return {placeId,locationName:record.locationName};
}
// Source link only: do not copy reviews, ratings, photos or author content into native records.
export function googleReviewsSourceLink(record,context){
  const association=verifiedBusinessAssociation(record,context);
  if(!association)return null;
  const url=new URL('https://www.google.com/maps/search/');
  url.searchParams.set('api','1');
  url.searchParams.set('query','Business');
  url.searchParams.set('query_place_id',association.placeId);
  return {label:'View business on Google Maps',url:url.href,source:'Google Maps'};
}
