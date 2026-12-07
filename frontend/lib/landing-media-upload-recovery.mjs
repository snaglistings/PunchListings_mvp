import {createHash,randomUUID} from 'node:crypto';
import {validLandingAsset} from './landing-media-safety.mjs';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const exact=(item,pending)=>({_id:item._id,id:item.id,storageKey:item.storageKey,isActive:false,'uploadPending.token':pending.token,'uploadPending.sha256':pending.sha256});
export async function storeLandingUpload(col,storage,item,bytes,batchId){
 if(!validLandingAsset(item)||item.sizeBytes!==bytes.length||typeof batchId!=='string'||!batchId)throw Error('Invalid upload evidence');
 const pending={token:randomUUID(),batchId,sha256:digest(bytes),createdAt:new Date()};
 const row={...item,isActive:false,uploadPending:pending};
 const result=await col.insertOne(row);
 row._id=result.insertedId;
 // If insertion acknowledgement is lost, no object was dispatched. If storage
 // or publish acknowledgement is lost, keep the exact claim and object.
 const uploaded=await storage.uploadFromBytes(row.storageKey,bytes);
 if(!uploaded?.ok)throw Error('Upload requires reconciliation');
 const changed=await col.updateOne(exact(row,pending),{$set:{isActive:true,updatedAt:new Date()},$unset:{uploadPending:''}});
 if(changed.matchedCount!==1)throw Error('Upload publication requires reconciliation');
 const {_id,uploadPending,...published}=row;
 return {...published,isActive:true};
}
// Offline operator primitive only; never invoked from public or admin HTTP.
// Caller must independently stop writers and approve the exact isolated target.
// Never deletes an object, and cannot publish corrupt or mismatched bytes.
export function assertOfflineMediaRecovery(D,env){
 const name=env.DB_NAME;
 if(env.APP_ENV!=='isolated'||env.CONFIRM_ISOLATED_STAGING!=='true'||env.LANDING_MEDIA_OFFLINE_RECOVERY_APPROVED!=='true'||!/^policy_staging_[A-Za-z0-9_]+$/.test(name??'')||D.databaseName!==name||env.MONGO_URL!=='mongodb://127.0.0.1:42491/'+name)throw Error('Offline disposable recovery target required');
}
export async function recoverLandingUpload(D,storage,id,{env=process.env,action='inspect'}={}){
 assertOfflineMediaRecovery(D,env);
 const col=D.collection('landing_page_media'),row=await col.findOne({id}),p=row?.uploadPending;
 if(!row?._id||row.isActive!==false||!p||typeof p.token!=='string'||!/^[a-f0-9]{64}$/.test(p.sha256??'')||!validLandingAsset(row,id)||await col.findOne({id,_id:{$ne:row._id}})||await col.findOne({storageKey:row.storageKey,_id:{$ne:row._id}}))throw Error('Upload evidence requires review');
 const status=await storage.exists(row.storageKey);
 if(!status?.ok||typeof status.value!=='boolean')throw Error('Storage outcome unknown');
 if(!status.value){
  if(action==='inspect')return {state:'missing',id};
  if(action!=='discardMissing')throw Error('Object is missing');
  const removed=await col.deleteOne(exact(row,p));
  if(removed.deletedCount!==1)throw Error('Upload claim changed');
  return {state:'compensated',id};
 }
 const hash=createHash('sha256');let length=0;
 for await(const chunk of storage.downloadAsStream(row.storageKey)){length+=chunk.length;if(length>row.sizeBytes)throw Error('Upload bytes exceed expected size');hash.update(chunk);}
 if(length!==row.sizeBytes||hash.digest('hex')!==p.sha256)throw Error('Upload bytes require reconciliation');
 if(action==='inspect')return {state:'verified',id};
 if(action!=='finalize')throw Error('Existing verified object cannot be discarded');
 const changed=await col.updateOne(exact(row,p),{$set:{isActive:true,updatedAt:new Date()},$unset:{uploadPending:''}});
 if(changed.matchedCount!==1)throw Error('Upload claim changed');
 return {state:'published',id};
}
