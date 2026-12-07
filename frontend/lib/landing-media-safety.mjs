// Pure metadata and browser URL boundary; no provider or database I/O.
const types={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',mp4:'video/mp4',webm:'video/webm'};
export function validLandingMediaId(id){
  return typeof id==='string'&&id.length<=80&&id.trim()===id&&/^[A-Za-z0-9_-]+$/.test(id);
}
export function validLandingAsset(item,id=item?.id){
  if(!item||!validLandingMediaId(id)||item.id!==id||typeof item.storageKey!=='string')return false;
  const key=/^landing-page\/([A-Za-z0-9_-]+)\.(jpg|jpeg|png|webp|mp4|webm)$/.exec(item.storageKey);
  if(!key||key[0]!==item.storageKey)return false;
  const stem=key[1],ext=key[2],suffix=stem.slice(id.length+1);
  if(stem!==id&&!(stem.startsWith(id+'-')&&/^[0-9]{13}$/.test(suffix)))return false;
  const kind=ext==='mp4'||ext==='webm'?'video':'image';
  return item.mediaType===kind&&item.mimeType===types[ext]&&Number.isSafeInteger(item.sizeBytes)&&item.sizeBytes>0&&item.sizeBytes<=(kind==='video'?50:15)*1024*1024;
}
export function safeLandingMediaUrl(item){
  if(!validLandingMediaId(item?.id))return null;
  const value=item.mediaUrl;
  if(typeof value!=='string'||value.trim()!==value)return null;
  const expected='/api/landing-media/assets/'+item.id;
  if(value===expected)return value;
  if(value.startsWith(expected+'?v=')&&/^[0-9]{1,16}$/.test(value.slice(expected.length+3)))return value;
  return null;
}
export function approvedCloudLandingStorage(env=process.env){
  return ['development','production'].includes(env.APP_ENV)&&env.LANDING_MEDIA_LIVE_APPROVED==='true'&&
    typeof env.LANDING_MEDIA_BUCKET_ID==='string'&&env.LANDING_MEDIA_BUCKET_ID.trim().length>0&&env.LANDING_MEDIA_BUCKET_ID.trim()===env.LANDING_MEDIA_BUCKET_ID;
}
