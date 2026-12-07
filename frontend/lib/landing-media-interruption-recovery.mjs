import {createHash} from 'node:crypto';
import {validLandingAsset,validLandingMediaId} from './landing-media-safety.mjs';
import {assertOfflineMediaRecovery} from './landing-media-upload-recovery.mjs';
async function exists(storage,key){const r=await storage.exists(key);if(!r?.ok||typeof r.value!=='boolean')throw Error('Unknown storage outcome');return r.value;}
async function verified(storage,item,sha){
 if(!/^[a-f0-9]{64}$/.test(sha??'')||!validLandingAsset(item))throw Error('Replacement evidence unavailable');
 if(!await exists(storage,item.storageKey))return false;
 let length=0;const h=createHash('sha256');
 for await(const chunk of storage.downloadAsStream(item.storageKey)){length+=chunk.length;if(length>item.sizeBytes)throw Error('Invalid object length');h.update(chunk);}
 if(length!==item.sizeBytes||h.digest('hex')!==sha)throw Error('Replacement bytes require review');
 return true;
}
// No object is deleted by offline recovery. Only confirmed absent objects may
// have their pending metadata finalized. All actions require stopped writers.
export async function recoverInterruptedMedia(D,storage,id,{env=process.env,action='inspect'}={}){
 assertOfflineMediaRecovery(D,env);
 if(env.LANDING_MEDIA_WRITERS_STOPPED!=='true'||!validLandingMediaId(id))throw Error('Stopped writers attestation and exact asset required');
 const col=D.collection('landing_page_media'),row=await col.findOne({id});
 if(!row?._id||!validLandingAsset(row,id)||row.uploadPending||await col.findOne({id,_id:{$ne:row._id}})||await col.findOne({storageKey:row.storageKey,_id:{$ne:row._id}}))throw Error('Ambiguous media evidence');
 const exact={_id:row._id,id,storageKey:row.storageKey,updatedAt:row.updatedAt??null,uploadPending:null};
 if(row.deletePending&&!row.replacePending&&row.isActive===false){
  if(!(row.deletePending instanceof Date))throw Error('Invalid removal claim');
  const present=await exists(storage,row.storageKey);
  if(action==='inspect')return {id,state:present?'delete-object-present':'delete-object-absent'};
  if(action!=='finalizeMissingDelete'||present)throw Error('Removal requires independent review');
  // Clear only matching fallback pointers before removing inactive metadata;
  // lost acknowledgements can be retried without affecting another asset.
  for(const field of ['fallbackMediaId','reducedMotionFallbackMediaId'])await D.collection('landing_page_media_settings').updateOne({id:'global',[field]:id},{$set:{[field]:''}});
  const r=await col.deleteOne({...exact,isActive:false,deletePending:row.deletePending,replacePending:null});
  if(r.deletedCount!==1)throw Error('Removal claim changed');
  return {id,state:'removal-finalized'};
 }
 if(row.replacePending&&!row.deletePending){
  const p=row.replacePending,next={...row,...p.next};
  if(!p.next||!(p.startedAt instanceof Date)||p.storageKey!==next.storageKey||next.storageKey===row.storageKey||next.id!==id||next.mediaType!==row.mediaType||typeof next.filename!=='string'||!validLandingAsset(next,id)||await col.findOne({storageKey:next.storageKey,_id:{$ne:row._id}}))throw Error('Replacement requires historical review');
  const present=await verified(storage,next,p.sha256);
  if(action==='inspect')return {id,state:present?'replacement-verified':'replacement-absent'};
  if(action!=='finalizeReplacement'||!present)throw Error('Replacement requires independent review');
  const r=await col.updateOne({...exact,deletePending:null,'replacePending.startedAt':p.startedAt,'replacePending.storageKey':p.storageKey,'replacePending.sha256':p.sha256},{$set:{storageKey:next.storageKey,filename:next.filename,mimeType:next.mimeType,sizeBytes:next.sizeBytes,mediaUrl:'/api/landing-media/assets/'+id+'?v='+Date.now(),updatedAt:new Date(),retainedReplacementObject:row.storageKey},$unset:{replacePending:''}});
  if(r.matchedCount!==1)throw Error('Replacement claim changed');
  return {id,state:'replacement-finalized',oldObjectRetained:true};
 }
 if(row.retainedReplacementObject&&!row.deletePending&&!row.replacePending){
  const key=row.retainedReplacementObject;
  // The previous key must belong to this exact asset. Validate its syntax
  // independently of the new MIME/type metadata (extension may differ).
  const ext=typeof key==='string'?key.split('.').at(-1):null;
  const mime={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',mp4:'video/mp4',webm:'video/webm'}[ext];
  if(key===row.storageKey||!mime||!validLandingAsset({...row,storageKey:key,mimeType:mime,sizeBytes:1},id)||await col.findOne({storageKey:key,_id:{$ne:row._id}}))throw Error('Old object identity requires review');
  const present=await exists(storage,key);
  if(action==='inspect')return {id,state:present?'old-object-retained':'old-object-absent'};
  if(action!=='acknowledgeMissingOldObject'||present)throw Error('Retained object requires independent review');
  const r=await col.updateOne({...exact,deletePending:null,replacePending:null,retainedReplacementObject:key},{$unset:{retainedReplacementObject:''}});
  if(r.matchedCount!==1)throw Error('Cleanup evidence changed');
  return {id,state:'old-object-absence-acknowledged'};
 }
 throw Error('No supported interrupted operation');
}
