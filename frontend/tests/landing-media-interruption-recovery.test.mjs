import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {recoverInterruptedMedia} from '../lib/landing-media-interruption-recovery.mjs';
const bytes=Buffer.from('abcdef'),sha=createHash('sha256').update(bytes).digest('hex');
const env={APP_ENV:'isolated',CONFIRM_ISOLATED_STAGING:'true',LANDING_MEDIA_OFFLINE_RECOVERY_APPROVED:'true',LANDING_MEDIA_WRITERS_STOPPED:'true',DB_NAME:'policy_staging_recovery_test',MONGO_URL:'mongodb://127.0.0.1:42491/policy_staging_recovery_test'};
const base={_id:'doc',id:'asset',storageKey:'landing-page/asset.png',mediaType:'image',mimeType:'image/png',sizeBytes:6,isActive:true,updatedAt:new Date('2026-12-07')};
const next={id:'asset',storageKey:'landing-page/asset-1796601600000.png',mediaType:'image',mimeType:'image/png',sizeBytes:6,filename:'new.png'};
function fixture(patch={},present=true,corrupt=false){
 const row={...base,...patch},writes=[];
 const col={findOne:async q=>q._id?.$ne?null:row,updateOne:async(q,u)=>{writes.push({q,u});Object.assign(row,u.$set??{});for(const k of Object.keys(u.$unset??{}))delete row[k];return {matchedCount:1};},deleteOne:async q=>{writes.push({q,delete:true});return {deletedCount:1};}};
 const D={databaseName:env.DB_NAME,collection:n=>n==='landing_page_media'?col:{updateOne:async(q,u)=>{writes.push({q,u,settings:true});return {matchedCount:1};}}};
 const storage={exists:async()=>({ok:true,value:present}),downloadAsStream:()=>Readable.from([corrupt?Buffer.from('xxxxxx'):bytes]),delete:()=>assert.fail('No object deletion in recovery')};
 return {D,storage,row,writes};
}
test('offline deletion finalizes only absent inactive exact claim; present object remains held',async()=>{
 const patch={isActive:false,deletePending:new Date()};
 const F=fixture(patch,false);
 assert.equal((await recoverInterruptedMedia(F.D,F.storage,'asset',{env})).state,'delete-object-absent');
 assert.equal(F.writes.length,0);
 assert.equal((await recoverInterruptedMedia(F.D,F.storage,'asset',{env,action:'finalizeMissingDelete'})).state,'removal-finalized');
 assert.equal(F.writes.at(-1).q._id,'doc');assert.equal(F.writes.filter(w=>w.settings).length,2);
 const G=fixture(patch,true);
 await assert.rejects(recoverInterruptedMedia(G.D,G.storage,'asset',{env,action:'finalizeMissingDelete'}));assert.equal(G.writes.length,0);
});
test('offline replacement verifies digest and retains old object; corrupt and unbound claims cannot publish',async()=>{
 const patch={replacePending:{startedAt:new Date(),storageKey:next.storageKey,next,sha256:sha}};
 const F=fixture(patch);
 assert.equal((await recoverInterruptedMedia(F.D,F.storage,'asset',{env})).state,'replacement-verified');
 assert.equal(F.writes.length,0);
 await recoverInterruptedMedia(F.D,F.storage,'asset',{env,action:'finalizeReplacement'});
 assert.equal(F.row.storageKey,next.storageKey);assert.equal(F.row.retainedReplacementObject,base.storageKey);
 for(const G of [fixture(patch,true,true),fixture({replacePending:{startedAt:new Date(),storageKey:next.storageKey}}),fixture(patch,false)]){
  await assert.rejects(recoverInterruptedMedia(G.D,G.storage,'asset',{env,action:'finalizeReplacement'}));assert.equal(G.writes.length,0);
 }
});
test('old object marker clears only when absent and stopped-writer target is attested',async()=>{
 const patch={...next,retainedReplacementObject:base.storageKey};
 const F=fixture(patch,false);
 await assert.rejects(recoverInterruptedMedia(F.D,F.storage,'asset',{env:{...env,LANDING_MEDIA_WRITERS_STOPPED:'false'},action:'acknowledgeMissingOldObject'}));
 await assert.rejects(recoverInterruptedMedia(F.D,F.storage,'asset',{env:{...env,APP_ENV:'production'}}));
 assert.equal(F.writes.length,0);
 assert.equal((await recoverInterruptedMedia(F.D,F.storage,'asset',{env,action:'acknowledgeMissingOldObject'})).state,'old-object-absence-acknowledged');
 assert.equal(Object.hasOwn(F.row,'retainedReplacementObject'),false);
 const G=fixture(patch,true);await assert.rejects(recoverInterruptedMedia(G.D,G.storage,'asset',{env,action:'acknowledgeMissingOldObject'}));assert.equal(G.writes.length,0);
});
