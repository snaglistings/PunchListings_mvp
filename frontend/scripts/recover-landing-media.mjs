// Run only on a disposable, offline clone. No provider or production target.
import {MongoClient} from 'mongodb';
import {stagingMediaRoot,localMediaStorage} from '../lib/staging-media-storage.mjs';
import {recoverLandingUpload,assertOfflineMediaRecovery} from '../lib/landing-media-upload-recovery.mjs';
import {recoverInterruptedMedia} from '../lib/landing-media-interruption-recovery.mjs';
import {validLandingMediaId} from '../lib/landing-media-safety.mjs';
const [kind,id,action='inspect',...rest]=process.argv.slice(2);
const actions={upload:['inspect','finalize','discardMissing'],interrupted:['inspect','finalizeMissingDelete','finalizeReplacement','acknowledgeMissingOldObject']};
try{
 if(rest.length||!Object.hasOwn(actions,kind)||!actions[kind].includes(action)||!validLandingMediaId(id))throw Error('Usage: node scripts/recover-landing-media.mjs upload|interrupted ASSET_ID [action]');
 const env=process.env;
 assertOfflineMediaRecovery({databaseName:env.DB_NAME},env);
 if(env.LANDING_MEDIA_WRITERS_STOPPED!=='true'||env.LANDING_MEDIA_STORAGE_MODE!=='isolated-local')throw Error('Explicit stopped writers and local storage required');
 const root=stagingMediaRoot(env);
 if(!root)throw Error('Local storage unavailable');
 const client=new MongoClient(env.MONGO_URL,{serverSelectionTimeoutMS:3000});
 try{
  await client.connect();
  const D=client.db(env.DB_NAME);
  if(!(await D.listCollections({name:'landing_page_media'}).toArray()).length)throw Error('Existing disposable collection required');
  const fn=kind==='upload'?recoverLandingUpload:recoverInterruptedMedia;
  const result=await fn(D,localMediaStorage(root),id,{env,action});
  process.stdout.write(JSON.stringify(result)+'\n');
 }finally{await client.close();}
}catch(e){process.stderr.write('Recovery held: '+String(e.message).slice(0,160)+'\n');process.exitCode=1;}
