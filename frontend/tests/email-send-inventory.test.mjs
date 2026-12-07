import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {needsPolicySession} from '../lib/policy-boundary.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
async function walk(dir){const out=[];for(const e of await readdir(path.join(root,dir),{withFileTypes:true})){if(e.name.startsWith('.')||['node_modules','tests','__pycache__','generated-artifacts'].includes(e.name))continue;const p=dir+'/'+e.name;if(e.isDirectory())out.push(...await walk(p));else if(/\.(js|jsx|mjs|ts|tsx|py)$/.test(e.name))out.push(p);}return out;}
const direct={
 'frontend/app/api/auth/forgot-password/route.js':'single-use password-reset capability; intentionally synchronous, redacted',
 'frontend/app/api/auth/verification/route.js':'account challenge; provider acceptance gates confirmation',
 'frontend/app/api/auth/login/route.js':'OPEN: direct lockout alert requires durable rate/identity redesign',
 'frontend/app/api/leads/route.js':'guest verification capability, production-only activation',
 'frontend/app/api/invoices/[id]/send/route.js':'explicit owner-authorized document delivery ledger',
 'frontend/app/api/quotes/[id]/send/route.js':'explicit owner-authorized document delivery ledger',
 'frontend/lib/email.js':'central provider transport only'
};
const workers=['account','communication','dispute','job-posted','lead','lifecycle','payment-receipt','quote'];
test('runtime email transport inventory: every direct import/call is reviewed and every worker has an exact protected POST',async()=>{
 const files=(await Promise.all(['frontend/app','frontend/lib','frontend/components','backend'].map(walk))).flat().sort(),found=[];
 for(const p of files){const s=await readFile(path.join(root,p),'utf8');
  // Conservative lexical inventory; import references include injectable callback
  // use, not merely literal calls. No claim to prove dynamic aliases unreachable.
  if(!/\bsendEmail\b|\bsend_email\b|\bresend\.emails\.send\b|\bResend\s*\(/.test(s))continue;
  const worker=workers.find(w=>p==='frontend/app/api/internal/'+w+'-email-worker/route.js'||w==='payment-receipt'&&p==='frontend/app/api/internal/payment-receipt-worker/route.js'||w==='job-posted'&&p==='frontend/app/api/internal/job-posted-worker/route.js');
  const disposition=worker?'durable outbox worker':direct[p]||'UNREVIEWED';
  found.push([p,disposition]);console.log('EMAIL-INVENTORY '+p+' — '+disposition);
  if(worker){const route='/api/internal/'+p.split('/').at(-2);assert.equal(needsPolicySession(route,'POST'),false);for(const m of ['GET','PATCH','DELETE','PUT'])assert.equal(needsPolicySession(route,m),true);assert.equal(needsPolicySession(route+'/extra','POST'),true);assert.match(s,/receiptWorkerAuthorized\(req\.headers\.get\('authorization'\),process\.env\.EMAIL_SCHEDULER_SECRET\)/);assert.match(s,/if\(!\w+DeliveryEnabled\(\)\)/);assert.ok(s.indexOf('receiptWorkerAuthorized(req')<s.indexOf('await getDb()'));assert.ok(s.includes("if(process.env.EMAIL_PROVIDER_ENABLED!=='true')"));assert.ok(s.indexOf("if(process.env.EMAIL_PROVIDER_ENABLED!=='true')")<s.indexOf('await getDb()'));}
 }
 assert.equal(found.filter(x=>x[1]==='durable outbox worker').length,workers.length);
 assert.deepEqual(found.filter(x=>x[1]==='UNREVIEWED'),[],'Unreviewed email transport references require classification');
});
