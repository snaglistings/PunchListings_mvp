import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const mirrors=new Set(['http://package-firewall.replit.local','http://package-firewall.replit.internal','https://package-firewall.replit.local','https://package-firewall.replit.internal']);
export function normalizeLockfile(lock){
 if(lock.lockfileVersion!==3||!lock.packages||typeof lock.packages!=='object')throw Error('Expected npm v3 package lock');
 const next=structuredClone(lock);
 let count=0;
 for(const [name,entry] of Object.entries(next.packages)){
  if(typeof entry.resolved!=='string')continue;
  const url=new URL(entry.resolved);
  if(!mirrors.has(url.origin)){
   if(/replit/i.test(url.hostname))throw Error('Unrecognized Replit registry: '+name);
   continue;
  }
  if(url.username||url.password||url.search||url.hash||!url.pathname.startsWith('/npm/')||!url.pathname.endsWith('.tgz')||!/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity??''))throw Error('Cannot safely relocate pinned tarball: '+name);
  entry.resolved='https://registry.npmjs.org'+url.pathname.slice(4);
  count++;
 }
 return {lock:next,count};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const path=process.argv[2];
 if(!path)throw Error('Supply CI working-copy lockfile path');
 const original=JSON.parse(readFileSync(path,'utf8'));
 const {lock,count}=normalizeLockfile(original);
 if(Object.values(lock.packages).some(e=>typeof e.resolved==='string'&&/package-firewall\.replit\./i.test(e.resolved)))throw Error('Unresolved mirror URLs remain');
 writeFileSync(path,JSON.stringify(lock,null,2)+'\n');
 console.log('CI-only registry URL normalization:',count);
}
