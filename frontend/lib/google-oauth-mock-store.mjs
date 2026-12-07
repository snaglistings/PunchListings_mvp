// Disposable local fixture store, NOT a production repository or multi-process lock.
import {mkdtempSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {mockOAuthAllowed} from './google-oauth-mock.mjs';

export function createDisposableMockAssociationStore(env){
  if(!mockOAuthAllowed(env))throw Error('MOAUTH_STORAGE_DISABLED');
  const root=mkdtempSync(join(tmpdir(),'pl-mock-oauth-'));
  const path=join(root,'associations.json');
  let closed=false;
  writeFileSync(path,'{}',{flag:'wx',mode:0o600});
  function check(){if(closed||!mockOAuthAllowed(env))throw Error('MOAUTH_STORAGE_DISABLED');}
  function read(){check();return JSON.parse(readFileSync(path,'utf8'));}
  function get(key){const rows=read();return Object.hasOwn(rows,key)?structuredClone(rows[key]):undefined;}
  function set(key,record){
    check();
    if(typeof key!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(key)||key!==record?.profileId||
       record.source!=='mock-google-business-profile-oauth'||!['synthetic-verified','revoked'].includes(record.status))
      throw Error('MOAUTH_STORAGE_INVALID');
    const rows=read();
    Object.defineProperty(rows,key,{value:structuredClone(record),enumerable:true,configurable:true,writable:true});
    const temp=join(root,randomUUID()+'.tmp');
    try{writeFileSync(temp,JSON.stringify(rows),{flag:'wx',mode:0o600});renameSync(temp,path);}
    finally{rmSync(temp,{force:true});}
  }
  return {
    get,set,
    dispose(){if(!closed){closed=true;rmSync(root,{recursive:true,force:true});}},
  };
}
