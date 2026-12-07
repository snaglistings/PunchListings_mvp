import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const workers=['account-email','communication-email','dispute-email','job-posted','lead-email','lifecycle-email','payment-receipt','quote-email'];
for(const worker of workers)test(worker+' worker rejects unauthorized, disabled and nonproduction execution before DB access',async()=>{
 const source=await readFile(new URL('../app/api/internal/'+worker+'-worker/route.js',import.meta.url),'utf8'),secret='s'.repeat(40);
 const modules={},activation={};
 for(const match of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g)){
  const names=match[1].split(',').map(s=>s.trim()),spec=match[2];
  if(spec==='next/server'){modules[spec]={NextResponse:{json:(body,{status=200}={})=>({body,status})}};continue;}
  if(spec==='@/lib/mongodb'){modules[spec]={getDb:async()=>{throw Error('DB must not run');}};continue;}
  if(spec==='@/lib/email'){modules[spec]={sendEmail:async()=>{throw Error('provider must not run');}};continue;}
  if(spec==='@/lib/transactional-templates.mjs'){modules[spec]={renderTemplate:()=>{throw Error('render must not run');}};continue;}
  const real=await import(new URL('../lib/'+spec.split('/').at(-1),import.meta.url));for(const n of names)if(n.endsWith('DeliveryEnabled'))activation[n]=real[n];modules[spec]=Object.fromEntries(names.map(n=>[n,n==='receiptWorkerAuthorized'?real[n]:n.endsWith('DeliveryEnabled')?()=>true:()=>{throw Error('worker must not run');}]));
 }
 async function call(token,env){
  const ctx=vm.createContext({process:{env}}),m=new vm.SourceTextModule(source,{context:ctx});
  await m.link(s=>{const deps=Object.fromEntries(Object.entries(modules[s]).map(([k,v])=>[k,k.endsWith('DeliveryEnabled')?()=>activation[k](env):v]));return new vm.SyntheticModule(Object.keys(deps),function(){for(const [k,v] of Object.entries(deps))this.setExport(k,v);},{context:ctx});});await m.evaluate();return m.namespace.POST({headers:{get:()=>token}});
 }
 const flags=Object.fromEntries(['ACCOUNT','COMMUNICATION','DISPUTE','JOB_POSTED','LEAD','LIFECYCLE','PAYMENT_RECEIPT','QUOTE'].map(n=>[n+'_EMAIL_ENABLED','true']));
 const env={...flags,EMAIL_SCHEDULER_SECRET:secret,EMAIL_PROVIDER_ENABLED:'true',APP_ENV:'production',NODE_ENV:'production',TRANSACTIONAL_EMAIL_ENABLED:'true',RESEND_API_KEY:'synthetic',RESEND_FROM_EMAIL:'fixture@example.test',APP_ORIGIN:'https://example.test'};
 const valid='Bearer '+secret;assert.equal(Object.keys(activation).length,1);
 assert.equal(Object.values(activation)[0](env),true);
 assert.equal((await call('Bearer wrong',env)).status,403);
 assert.equal((await call(valid,{...env,EMAIL_SCHEDULER_SECRET:''})).status,403);
 for(const override of [{EMAIL_PROVIDER_ENABLED:undefined},{EMAIL_PROVIDER_ENABLED:'false'},{APP_ENV:'staging'},{APP_ENV:'isolated'},{NODE_ENV:'development'},{TRANSACTIONAL_EMAIL_ENABLED:'false'},{RESEND_API_KEY:''},{RESEND_FROM_EMAIL:''},{APP_ORIGIN:'http://example.test'},Object.fromEntries(Object.keys(flags).map(k=>[k,'false']))])assert.equal((await call(valid,{...env,...override})).body.disabled,true);
 // Active gate reaches the sentinel DB without contacting any real provider.
 await assert.rejects(call(valid,env),/DB must not run/);
});
