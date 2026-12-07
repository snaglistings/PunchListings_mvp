import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
// A deployment-supplied source SHA is a declaration, not the compiled artifact.
// Return only a bounded public build identifier, never its filesystem path.
export async function runtimeBuildIdentity(env=process.env,{read=readFile,cwd=process.cwd()}={}){
 const raw=env.PUNCHLISTINGS_BUILD_SHA||env.GITHUB_SHA||'';
 const declaredSha=/^[a-f0-9]{7,64}$/i.test(raw)?raw:null;
 let artifactId=null;
 if(env.NODE_ENV==='production'){
  try{
   const id=(await read(join(cwd,'.next','BUILD_ID'),'utf8')).trim();
   if(/^[A-Za-z0-9_-]{1,128}$/.test(id))artifactId=id;
  }catch{}
 }
 return {declaredSha,artifactId,sourceBinding:'not independently verified by runtime'};
}
