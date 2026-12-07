import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {storeLandingUpload,recoverLandingUpload} from '../lib/landing-media-upload-recovery.mjs';
const item={id:'asset',storageKey:'landing-page/asset.png',mediaType:'image',mimeType:'image/png',sizeBytes:6,isActive:true};
const bytes=Buffer.from('abcdef');
const env={APP_ENV:'isolated',CONFIRM_ISOLATED_STAGING:'true',LANDING_MEDIA_OFFLINE_RECOVERY_APPROVED:'true',DB_NAME:'policy_staging_upload_unit',MONGO_URL:'mongodb://127.0.0.1:42491/policy_staging_upload_unit'};
function fixture({lost=false,failed=false,missing=false}={}){
 let row=null,object=null,ackLost=lost;const events=[];
 const col={
  insertOne:async r=>{row=structuredClone({...r,_id:'doc'});events.push('intent');return {insertedId:'doc'};},
  findOne:async q=>q._id?.$ne?null:row,
  updateOne:async(q,u)=>{assert.equal(q._id,'doc');assert.equal(q['uploadPending.token'],row.uploadPending.token);Object.assign(row,u.$set);delete row.uploadPending;events.push('publish');if(ackLost){ackLost=false;throw Error('lost acknowledgement');}return {matchedCount:1};},
  deleteOne:async q=>{assert.equal(q._id,'doc');assert.equal(q['uploadPending.token'],row.uploadPending.token);assert.equal(row.isActive,false);row=null;return {deletedCount:1};}
 };
 const storage={uploadFromBytes:async(key,b)=>{assert.equal(key,item.storageKey);assert.equal(row.isActive,false);events.push('write');if(!missing)object=Buffer.from(b);return {ok:!failed};},exists:async()=>({ok:true,value:!!object}),downloadAsStream:()=>Readable.from([object]),delete:async()=>assert.fail('must not delete object')};
 const D={databaseName:env.DB_NAME,collection:()=>col};
 return {col,storage,D,events,row:()=>row,object:()=>object,corrupt:()=>{object=Buffer.from('xxxxxx');}};
}
test('upload persists inactive checksum-bound intent before object write, then publishes',async()=>{
 const F=fixture();const r=await storeLandingUpload(F.col,F.storage,item,bytes,'batch');
 assert.equal(r.isActive,true);assert.deepEqual(F.events,['intent','write','publish']);assert.equal(F.row().uploadPending,undefined);
});
test('lost publish acknowledgement preserves active metadata and object',async()=>{
 const F=fixture({lost:true});await assert.rejects(storeLandingUpload(F.col,F.storage,item,bytes,'batch'),/lost acknowledgement/);
 assert.equal(F.row().isActive,true);assert.deepEqual(F.object(),bytes);
});
test('uncertain write with verified bytes can be recovered without object deletion; corrupt bytes cannot publish',async()=>{
 for(const corrupt of [false,true]){
 const F=fixture({failed:true});await assert.rejects(storeLandingUpload(F.col,F.storage,item,bytes,'batch'));
 assert.equal(F.row().isActive,false);
 if(corrupt){F.corrupt();await assert.rejects(recoverLandingUpload(F.D,F.storage,item.id,{env,action:'finalize'}),/bytes require reconciliation/);assert.equal(F.row().isActive,false);}
 else{assert.equal((await recoverLandingUpload(F.D,F.storage,item.id,{env})).state,'verified');assert.equal((await recoverLandingUpload(F.D,F.storage,item.id,{env,action:'finalize'})).state,'published');assert.deepEqual(F.object(),bytes);}
 }
});
test('offline compensation removes only confirmed missing inactive intent, and rejects original target',async()=>{
 const F=fixture({failed:true,missing:true});await assert.rejects(storeLandingUpload(F.col,F.storage,item,bytes,'batch'));
 await assert.rejects(recoverLandingUpload(F.D,F.storage,item.id,{env:{...env,APP_ENV:'development'},action:'discardMissing'}),/disposable/);
 assert.equal((await recoverLandingUpload(F.D,F.storage,item.id,{env,action:'discardMissing'})).state,'compensated');assert.equal(F.row(),null);
});
