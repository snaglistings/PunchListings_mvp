import {mkdir,writeFile,stat,unlink} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {join} from 'node:path';
export function stagingMediaRoot(env=process.env){
 if(env.LANDING_MEDIA_STORAGE_MODE!=='isolated-local')return null;
  if(env.CONFIRM_ISOLATED_STAGING!=='true'||!['http://127.0.0.1:5000','http://127.0.0.1:5001'].includes(env.APP_ORIGIN)||!/^policy_staging_[A-Za-z0-9_]+$/.test(env.DB_NAME||'')||env.MONGO_URL!==`mongodb://127.0.0.1:42491/${env.DB_NAME}`||env.TWILIO_MODE!=='mock'||env.SMS_LIVE_APPROVED!=='false'||env.RESEND_API_KEY||env.LANDING_MEDIA_BUCKET_ID||!/^\/[^\n]*\/punchlistings-staging\.[A-Za-z0-9]+$/.test(env.TMPDIR||''))throw Error('Refusing unsafe isolated media storage configuration');
 return join(env.TMPDIR,'media-objects');
}
export function localMediaStorage(root){
 const path=key=>{if(typeof key!=='string'||!/^landing-page\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp|mp4|webm)$/.test(key))throw Error('Invalid media key');return join(root,key.slice('landing-page/'.length));};
 return {
  async uploadFromBytes(key,bytes){try{const target=path(key);await mkdir(root,{recursive:true,mode:0o700});await writeFile(target,bytes,{flag:'wx',mode:0o600});return {ok:true};}catch{return {ok:false,error:{message:'Isolated media write failed'}};}},
  async exists(key){try{return {ok:true,value:(await stat(path(key))).isFile()};}catch(e){return e.code==='ENOENT'?{ok:true,value:false}:{ok:false};}},
  downloadAsStream(key){return createReadStream(path(key));},
  async delete(key,options={}){try{await unlink(path(key));return {ok:true};}catch(e){return {ok:options.ignoreNotFound===true&&e.code==='ENOENT'};}}
 };
}
