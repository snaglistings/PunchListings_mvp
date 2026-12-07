import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {localMediaStorage} from '../lib/staging-media-storage.mjs';
const e=process.env;
assert.equal(e.OFFLINE_OPERATOR_DISPOSABLE,'true');
assert.equal(e.GITHUB_ACTIONS,'true');
for(const k of ['MONGO_URL','DB_NAME','JWT_SECRET','RESEND_API_KEY','GROQ_API_KEY','GOOGLE_PLACES_API_KEY','LANDING_MEDIA_BUCKET_ID','STRIPE_SECRET_KEY','TWILIO_AUTH_TOKEN'])assert.ok(!e[k],k);
const name='policy_staging_operator_'+randomUUID().replaceAll('-','');
const root=await mkdtemp('/tmp/punchlistings-staging.');
const uri='mongodb://127.0.0.1:42491/'+name;
const client=new MongoClient(uri,{serverSelectionTimeoutMS:3000});
const D=client.db(name),bytes=Buffer.from('synthetic fixture'),sha=createHash('sha256').update(bytes).digest('hex');
const env={PATH:e.PATH,HOME:e.HOME,APP_ENV:'isolated',CONFIRM_ISOLATED_STAGING:'true',DB_NAME:name,MONGO_URL:uri,APP_ORIGIN:'http://127.0.0.1:5000',TWILIO_MODE:'mock',SMS_LIVE_APPROVED:'false',TMPDIR:root,LANDING_MEDIA_STORAGE_MODE:'isolated-local',LANDING_MEDIA_OFFLINE_RECOVERY_APPROVED:'true',LANDING_MEDIA_WRITERS_STOPPED:'true',HISTORICAL_READ_ONLY_APPROVED:'true',HISTORICAL_WRITERS_STOPPED:'true'};
const storage=localMediaStorage(join(root,'media-objects'));
function cli(script,args,code=0,override={}){
 const r=spawnSync(process.execPath,['scripts/'+script+'.mjs',...args],{env:{...env,...override},encoding:'utf8',timeout:15000});
 assert.equal(r.status,code,String(r.stderr||r.stdout).slice(0,500));
 return code===1?null:JSON.parse(r.stdout);
}
const media=id=>({id,storageKey:'landing-page/'+id+'.png',mediaType:'image',mimeType:'image/png',sizeBytes:bytes.length,filename:'fixture.png',isActive:false,updatedAt:new Date()});
let owned=false;
try{
 await client.connect();assert.equal((await D.listCollections().toArray()).length,0);
 await D.createCollection('landing_page_media');owned=true;
 const C=D.collection('landing_page_media'),settings=D.collection('landing_page_media_settings');
 for(const id of ['upload','missing']){
  const row=media(id);await C.insertOne({...row,uploadPending:{token:randomUUID(),batchId:'fixture',sha256:sha,createdAt:new Date()}});
  if(id==='upload')assert.equal((await storage.uploadFromBytes(row.storageKey,bytes)).ok,true);
 }
 assert.equal(cli('recover-landing-media',['upload','upload']).state,'verified');
 assert.equal((await C.findOne({id:'upload'})).isActive,false);
 cli('recover-landing-media',['upload','upload','finalize'],1,{LANDING_MEDIA_WRITERS_STOPPED:'false'});
 assert.equal(cli('recover-landing-media',['upload','upload','finalize']).state,'published');
 assert.equal((await C.findOne({id:'upload'})).isActive,true);
 assert.equal(cli('recover-landing-media',['upload','missing','discardMissing']).state,'compensated');
 assert.equal(await C.countDocuments({id:'missing'}),0);
 const old=media('replace'),next={...old,storageKey:'landing-page/replace-1796601600000.png'};
 await C.insertOne({...old,isActive:true,replacePending:{startedAt:new Date(),storageKey:next.storageKey,next,sha256:sha}});
 for(const row of [old,next])assert.equal((await storage.uploadFromBytes(row.storageKey,bytes)).ok,true);
 assert.equal(cli('recover-landing-media',['interrupted','replace']).state,'replacement-verified');
 assert.equal(cli('recover-landing-media',['interrupted','replace','finalizeReplacement']).state,'replacement-finalized');
 assert.equal((await C.findOne({id:'replace'})).storageKey,next.storageKey);
 assert.deepEqual(await readFile(join(root,'media-objects','replace.png')),bytes);
 cli('recover-landing-media',['interrupted','replace','acknowledgeMissingOldObject'],1);
 assert.equal((await storage.delete(old.storageKey)).ok,true); // synthetic operator removal, outside recovery command
 assert.equal(cli('recover-landing-media',['interrupted','replace','acknowledgeMissingOldObject']).state,'old-object-absence-acknowledged');
 await C.insertOne({...media('deleted'),deletePending:new Date()});
 await settings.insertOne({id:'global',fallbackMediaId:'deleted',reducedMotionFallbackMediaId:'upload'});
 assert.equal(cli('recover-landing-media',['interrupted','deleted','finalizeMissingDelete']).state,'removal-finalized');
 assert.equal(await C.countDocuments({id:'deleted'}),0);
 assert.equal((await settings.findOne({id:'global'})).reducedMotionFallbackMediaId,'upload');
 assert.equal((await settings.findOne({id:'global'})).fallbackMediaId,'');
 console.log('PASS: actual offline media CLI upload, missing compensation, replacement, retained object, deletion, stopped writer guard');
 const p={id:'fixture-pro',userId:'fixture-user',skillIds:['skill'],rating:3,reviewsCount:2};
 const inserted=await D.collection('pro_profiles').insertOne(p);
 const job={id:'fixture-job',clientId:'fixture-client',assignedProId:p.id,status:'completed'};
 const j=await D.collection('jobs').insertOne(job);
 await D.collection('reviews').insertOne({id:'fixture-review',proId:p.id,proDocumentId:inserted.insertedId,proUserId:p.userId,rating:5,authorId:job.clientId,jobId:job.id,jobDocumentId:j.insertedId});
 await D.collection('skills').insertOne({id:'skill'});
 await D.collection('pro_skills').insertOne({proId:p.id,skillId:'skill',profileRecordId:p._id,profileUserId:p.userId});
 const snap=async()=>JSON.stringify(await Promise.all(['pro_profiles','jobs','reviews','skills','pro_skills'].map(n=>D.collection(n).find({}).sort({_id:1}).toArray())));
 let before=await snap();
 assert.equal(cli('reconcile-historical-records',['skills',p.id]).status,'consistent');
 const review=cli('reconcile-historical-records',['reviews',p.id]);assert.deepEqual(review.proposed,{rating:5,reviewsCount:1});
 assert.equal(await snap(),before);
 await D.collection('reviews').insertOne({id:'legacy',proId:p.id,source:'google',rating:4});
 await D.collection('pro_skills').insertOne({proId:p.id,skillId:'unbound'});
 before=await snap();
 assert.equal(cli('reconcile-historical-records',['reviews',p.id],2).status,'HOLD');
 assert.equal(cli('reconcile-historical-records',['skills',p.id],2).status,'HOLD');
 assert.equal(await snap(),before);
 console.log('PASS: actual historical reconciliation CLI verified and HOLD findings, exact before/after data unchanged');
}finally{
 try{if(owned)await D.dropDatabase();}finally{await client.close();await rm(root,{recursive:true,force:true});}
}
