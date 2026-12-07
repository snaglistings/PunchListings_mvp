import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {needsPolicySession} from '../lib/policy-boundary.mjs';
const root=fileURLToPath(new URL('../app/api/',import.meta.url));
async function walk(dir){let out=[];for(const e of await readdir(dir,{withFileTypes:true})){const p=join(dir,e.name);if(e.isDirectory())out.push(...await walk(p));else if(/^route\.(js|jsx|ts|tsx|mjs)$/.test(e.name))out.push(p);}return out;}
test('method-level discovery classifies each exported handler and rejects unclassified modules',async()=>{
 const paths=(await walk(root)).sort(),methods=[];
 for(const path of paths){const s=await readFile(path,'utf8'),suffix=relative(root,path).replace(/\\/g,'/').replace(/\/route\.[^.]+$/,'');
  const route='/api/'+suffix,example=route.replace(/\[\[\.\.\.[^\]]+\]\]/g,'audit-fixture').replace(/\[(?:\.\.\.)?[^\]]+\]/g,'audit-fixture');
  const declared=new Set([...s.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b|export\s+const\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g)].map(m=>m[1]||m[2]));
  for(const m of s.matchAll(/export\s*\{([^}]+)\}/g))for(const item of m[1].split(',')){const name=item.trim().split(/\s+as\s+/).at(-1);if(/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(name))declared.add(name);}
  assert.ok(declared.size,'No exported HTTP method discovered: '+route);
  for(const method of [...declared].sort()){
   const defaultSession=needsPolicySession(example,method),guestSession=needsPolicySession(example,method,true);
   const boundary=defaultSession?(guestSession?'session':'guest-capability'):'exception';
   const signal=/getUserFromRequest|getSessionUser|require(?:Admin|Role|Moderator)|receiptWorkerAuthorized|verifyToken|with.*Auth/.test(s)?'guard-reference':'manual-review';
   methods.push({route,method,boundary,signal});console.log('METHOD-INVENTORY '+method+' '+route+' '+boundary+' '+signal);
  }
 }
 assert.ok(paths.length>=147&&methods.length>=paths.length);
 console.log('METHOD-INVENTORY-TOTAL modules='+paths.length+' methods='+methods.length+' session='+methods.filter(m=>m.boundary==='session').length+' guest-capability='+methods.filter(m=>m.boundary==='guest-capability').length+' exception='+methods.filter(m=>m.boundary==='exception').length);
});
