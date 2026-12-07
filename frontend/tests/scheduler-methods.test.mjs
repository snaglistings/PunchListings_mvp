import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const workers=['account-email','communication-email','dispute-email','job-posted','lead-email','lifecycle-email','payment-receipt','quote-email'];
for(const worker of workers)test(worker+' worker rejects unauthorized, disabled and nonproduction execution before DB access',async()=>{
 const source=await readFile(new URL('../app/api/internal/'+worker+'-worker/route.js',import.meta.url),'utf8'),secret='s'.repeat(40);
 const modules={};
 for(const match of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g)){
  const names=match[1].split(',').map(s=>s.trim()),spec=match[2];
  if(spec==='next/server'){modules[spec]={NextResponse:{json:(body,{status=200}={})=>({body,status})}};continue;}
  if(spec==='@/lib/mongodb'){modules[spec]={getDb:async()=>{throw Error('DB must not run');}};continue;}
  if(spec==='@/lib/email'){modules[spec]={sendEmail:async()=>{throw Error('provider must not run');}};continue;}
  if(spec==='@/lib/transactional-templates.mjs'){modules[spec]={renderTemplate:()=>{throw Error('render must not run');}};continue;}
  const real=await import(new URL('../lib/'+spec.split('/').at(-1),import.meta.url));modules[spec]=Object.fromEntries(names.map(n=>[n,n==='receiptWorkerAuthorized'?real[n]:n.endsWith('DeliveryEnabled')?()=>true:()=>{throw Error('worker must not run');}]));
 }
 async function call(token,env,individual=true){
  const ctx=vm.createContext({process:{env}}),m=new vm.SourceTextModule(source,{context:ctx});
  await m.link(s=>{const deps=Object.fromEntries(Object.entries(modules[s]).map(([k,v])=>[k,k.endsWith('DeliveryEnabled')?()=>individual:v]));return new vm.SyntheticModule(Object.keys(deps),function(){for(const [k,v] of Object.entries(deps))this.setExport(k,v);},{context:ctx});});await m.evaluate();return m.namespace.POST({headers:{get:()=>token}});
 }
 assert.equal((await call('Bearer wrong',{EMAIL_SCHEDULER_SECRET:secret,EMAIL_PROVIDER_ENABLED:'true'})).status,403);
 const valid='Bearer '+secret;
 for(const env of [{EMAIL_SCHEDULER_SECRET:secret},{EMAIL_SCHEDULER_SECRET:secret,EMAIL_PROVIDER_ENABLED:'false'}])assert.equal((await call(valid,env)).body.disabled,true);
 assert.equal((await call(valid,{EMAIL_SCHEDULER_SECRET:secret,EMAIL_PROVIDER_ENABLED:'true'},false)).body.disabled,true);
});
