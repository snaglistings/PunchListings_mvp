import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {Script} from 'node:vm';
import {MongoClient} from 'mongodb';
import bcrypt from 'bcryptjs';
import {chromium} from 'playwright';
import {writeFile} from 'node:fs/promises';

const name=process.env.DB_NAME,uri=process.env.MONGO_URL,base=process.env.APP_ORIGIN;
assert.equal(process.env.CONFIRM_ISOLATED_STAGING,'true');
assert.match(name??'',/^policy_staging_[A-Za-z0-9_]+$/);
assert.equal(uri,'mongodb://127.0.0.1:42491/'+name);
assert.equal(base,'http://127.0.0.1:5000');
assert.equal(process.env.TWILIO_MODE,'mock');
assert.equal(process.env.NODE_ENV,'production','browser release gate requires compiled production runtime');
assert.notEqual(process.env.PUNCHLISTINGS_BUILD,'1','build isolation flag must not leak into runtime');
for(const key of ['RESEND_API_KEY','STRIPE_API_KEY','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','TWILIO_AUTH_TOKEN','OPENAI_API_KEY','GOOGLE_AI_API_KEY'])assert.ok(!process.env[key],key);
const mongo=new MongoClient(uri);await mongo.connect();const D=mongo.db(name);
const fields=['acceptedTos','acceptedPrivacy','acceptedGuidelines','policyAcceptanceHistory'];
const legacy={acceptedTos:{version:'legacy-terms',at:new Date('2026-01-02T00:00:00Z'),note:'retain exactly'},acceptedPrivacy:{version:'legacy-privacy',at:new Date('2026-01-03T00:00:00Z')},policyAcceptanceHistory:[{slug:'terms',version:'older',at:new Date('2025-01-01T00:00:00Z')}]};
const evidence=async id=>{const u=await D.collection('users').findOne({id});return Object.fromEntries(fields.filter(k=>Object.hasOwn(u,k)).map(k=>[k,u[k]]))};
const versions=policies=>Object.fromEntries(policies.map(p=>[p.slug,p.version]));
const cookie=r=>r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
async function api(path,opts={}){const {body,auth,method=body?'POST':'GET'}=opts;const response=await fetch(base+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(auth?{cookie:auth}:{})},...(body?{body:JSON.stringify(body)}:{})});return {response,data:await response.json()};}
const signup=(role,agreements)=>({email:randomUUID()+'@example.invalid',password:randomBytes(16).toString('hex'),name:'Isolated consent test',role,agreements});
async function reject(role,agreements){const body=signup(role,agreements),r=await api('/api/auth/signup',{body});assert.equal(r.response.status,409,JSON.stringify(r.data));assert.equal(r.data.code,'POLICY_ACCEPTANCE_REQUIRED');assert.equal(await D.collection('users').countDocuments({email:body.email}),0);}
let browser;
try{
 if(process.argv.includes('--prepare')){
  assert.equal((await D.listCollections().toArray()).length,0);
  await D.collection('settings').insertOne({id:'global',siteName:'Isolated consent test',leadCost:5});
  await D.collection('users').createIndex({email:1},{unique:true});
  const accounts={};
  for(const role of ['client','pro','admin','subAdmin','moderator']){
   const id=randomUUID(),email=randomUUID()+'@example.invalid',password=randomBytes(16).toString('hex');
   await D.collection('users').insertOne({id,email,name:'Existing '+role,role,password:await bcrypt.hash(password,10),status:'active',tokenVersion:0,...(role==='client'?legacy:{})});
   if(role==='client')await D.collection('client_profiles').insertOne({id:randomUUID(),userId:id,email,favorites:[],moodboard:[],inspirationImages:[]});
   if(role==='pro')await D.collection('pro_profiles').insertOne({id:randomUUID(),userId:id,email,businessName:'Fixture Pro',credits:20,services:[],rating:0});
   accounts[role]={id,email,password};
  }
  await writeFile(process.env.CONSENT_FIXTURE,JSON.stringify(accounts),{mode:0o600});
 }else{
  const {readFile}=await import('node:fs/promises'),accounts=JSON.parse(await readFile(process.env.CONSENT_FIXTURE,'utf8'));
  const initial=(await api('/api/legal')).data.policies;assert.equal(initial.length,3);
  for(const role of ['client','pro']){
   for(const bad of [undefined,{}, {terms:true,privacy:true,guidelines:true},versions(initial.slice(0,2)),{...versions(initial),terms:'stale'}])await reject(role,bad);
   const good=await api('/api/auth/signup',{body:signup(role,versions(initial))});assert.equal(good.response.status,200,JSON.stringify(good.data));
   const u=await D.collection('users').findOne({id:good.data.user.id});
   assert.equal(u.role,role);assert.equal(u.policyAcceptanceHistory.length,3);
   for(const [i,p] of initial.entries()){assert.equal(u[fields[i]].version,p.version);assert.ok(u[fields[i]].at instanceof Date);assert.equal((await D.collection('policy_versions').findOne({_id:p.version})).content,p.content);}
  }
  console.log('PASS both signup roles reject missing, boolean and stale consent and archive exact current content');
  for(const [role,a] of Object.entries(accounts)){
   a.before=await evidence(a.id);const login=await api('/api/auth/login',{body:{email:a.email,password:a.password,role:['client','pro'].includes(role)?role:'admin'}});
   assert.equal(login.response.status,200,JSON.stringify(login.data));assert.equal(login.data.policyAcceptanceRequired,false);
   a.auth=cookie(login.response);a.refresh=login.data.refreshToken;
   assert.deepEqual((await api('/api/auth/session',{auth:a.auth})).data,{authenticated:true});
   assert.equal((await api('/api/auth/me',{auth:a.auth})).response.status,200);
   assert.equal((await api('/api/legal?status=1',{auth:a.auth})).data.required,false);
   assert.deepEqual(await evidence(a.id),a.before);
  }
  console.log('PASS all five existing account roles sign in without new consent or evidence mutation');
  const client=accounts.client,admin=accounts.admin,old=initial[0];
  const body={slug:old.slug,title:old.title,content:old.content+'\n\nIsolated revision',expectedVersion:old.version};
  for(const role of ['client','pro','moderator'])assert.equal((await api('/api/cms',{method:'PUT',body,auth:accounts[role].auth})).response.status,403);
  assert.equal((await api('/api/cms',{method:'PUT',body})).response.status,403);
  assert.equal((await api('/api/cms',{method:'PUT',body,auth:admin.auth})).response.status,200);
  assert.equal((await api('/api/cms',{method:'PUT',body,auth:admin.auth})).response.status,409);
  await reject('client',versions(initial));
  const current=(await api('/api/legal')).data.policies;assert.notEqual(current[0].version,old.version);
  for(const a of Object.values(accounts)){assert.equal((await api('/api/auth/me',{auth:a.auth})).response.status,200);assert.deepEqual(await evidence(a.id),a.before);}
  assert.equal((await D.collection('policy_versions').findOne({_id:old.version})).content,old.content);
  console.log('PASS publication preserves existing sessions and evidence, archives prior version and rejects stale signup');
  assert.equal((await api('/api/auth/me')).response.status,401);
  await D.collection('users').updateOne({id:client.id},{$set:{status:'suspended'}});
  assert.deepEqual((await api('/api/auth/session',{auth:client.auth})).data,{authenticated:false});
  assert.equal((await api('/api/auth/login',{body:{email:client.email,password:client.password,role:'client'}})).response.status,401);
  assert.equal((await api('/api/auth/refresh',{body:{refreshToken:client.refresh}})).response.status,401);
  await D.collection('users').updateOne({id:client.id},{$set:{status:'active'},$inc:{tokenVersion:1}});
  assert.equal((await api('/api/auth/me',{auth:client.auth})).response.status,401);
  assert.equal((await api('/api/auth/refresh',{body:{refreshToken:client.refresh}})).response.status,401);
  console.log('PASS suspended accounts, revoked refresh/access tokens and unauthenticated me denied');
  const relogin=await api('/api/auth/login',{body:{email:client.email,password:client.password,role:'client'}});client.auth=cookie(relogin.response);
  assert.equal((await api('/api/tos',{auth:client.auth,body:{tos:true,privacy:true,guidelines:true}})).response.status,409);
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});const page=await browser.newPage({viewport:{width:1440,height:1000}});
  // Capture parser-level evidence before navigation. Do not log source text, cookies or credentials.
  const cdp=await page.context().newCDPSession(page);
  let failedScripts=[],browserErrors=[];
  const pathOnly=value=>{try{const u=new URL(value,base);return u.origin===base?u.pathname:u.protocol==='http:'||u.protocol==='https:'?'[external]':u.protocol;}catch{return '[unavailable]';}};
  cdp.on('Debugger.scriptFailedToParse',event=>{if(failedScripts.length<20)failedScripts.push({scriptId:event.scriptId,url:pathOnly(event.url||base),line:event.startLine,column:event.startColumn,endLine:event.endLine,endColumn:event.endColumn,length:event.length,hash:event.hash,isModule:event.isModule});});
  cdp.on('Runtime.exceptionThrown',({exceptionDetails:d})=>{if(browserErrors.length<20)browserErrors.push({text:d.text,url:pathOnly(d.url||base),line:d.lineNumber,column:d.columnNumber,scriptId:d.scriptId,frames:(d.stackTrace?.callFrames??[]).slice(0,4).map(x=>({url:pathOnly(x.url||base),line:x.lineNumber,column:x.columnNumber}))});});
  await cdp.send('Debugger.enable');await cdp.send('Runtime.enable');
  // Compare the exact failed generated script with a separately fetched response.
  // No raw script bodies or credentials are written to the CI logs.
  async function independentAssetEvidence(event){
   if(!event.url.startsWith('/_next/static/')||!event.url.endsWith('.js'))return {};
   try{
    const response=await fetch(base+event.url,{headers:{'Accept-Encoding':'identity'},cache:'no-store',signal:AbortSignal.timeout(15000)});
    const bytes=Buffer.from(await response.arrayBuffer());
    const source=bytes.toString('utf8');
    const evidence={assetStatus:response.status,assetBytes:bytes.length,assetContentLength:response.headers.get('content-length'),assetEncoding:response.headers.get('content-encoding'),assetSha256:createHash('sha256').update(bytes).digest('hex')};
    if(response.ok&&!event.isModule){try{new Script(source,{filename:'independent-asset.js'});evidence.assetNodeParse='PASS';}catch(e){evidence.assetNodeParse=e.name;}}
    return evidence;
   }catch(error){return {assetProbeError:error.name};}
  }
  async function parserEvidence(){
   return await Promise.all(failedScripts.map(async event=>{
    try{const {scriptSource}=await cdp.send('Debugger.getScriptSource',{scriptId:event.scriptId});if(typeof scriptSource!=='string')return event;
     const result={...event,sha256:createHash('sha256').update(scriptSource).digest('hex'),sourceLength:scriptSource.length};
     if(!event.isModule){try{new Script(scriptSource,{filename:'browser-script.js'});result.nodeParse='PASS';}catch(e){result.nodeParse=e.name;const match=String(e.stack??'').match(/browser-script\.js:(\d+)/);if(match){result.nodeLine=Number(match[1]);const line=scriptSource.split('\n')[result.nodeLine-1]??'';result.lineLength=line.length;result.controlCodes=Array.from(line).map((ch,index)=>({code:ch.charCodeAt(0),index})).filter(x=>x.code<32&&x.code!==9||[0x2028,0x2029,0xfffd].includes(x.code)).slice(0,20);}}}
     return {...result,...await independentAssetEvidence(event)};
    }catch{return {...event,...await independentAssetEvidence(event)};}
   }));
  }
  let polls=0;await page.route('**/api/legal?status=1',route=>{polls++;return route.fulfill({status:503,body:'{}'});});
  for(const path of ['/signup','/pro/signup']){
   failedScripts=[];browserErrors=[];
   const diagnostics=[]; const remember=(entry)=>{if(diagnostics.length<40)diagnostics.push(entry);};
   const onError=error=>remember({type:'pageerror',name:error.name,message:String(error.message).slice(0,350),stack:String(error.stack??'').split('\n').slice(0,5).map(line=>line.replace(/https?:\/\/[^\s)]+/g,url=>pathOnly(url))).join('\n').slice(0,600)});
   const onConsole=message=>{if(['error','warning'].includes(message.type()))remember({type:'console',level:message.type(),message:message.text().slice(0,350)});};
   const onFailed=request=>{const url=new URL(request.url());if(url.origin===base)remember({type:'requestfailed',path:url.pathname,error:request.failure()?.errorText});};
   const onResponse=response=>{const url=new URL(response.url());if(url.origin===base&&(url.pathname==='/api/legal'||response.status()>=400))remember({type:'response',path:url.pathname,status:response.status()});};
   page.on('pageerror',onError);page.on('console',onConsole);page.on('requestfailed',onFailed);page.on('response',onResponse);
   await page.addInitScript(()=>{window.__consentCspViolations=[];document.addEventListener('securitypolicyviolation',event=>{if(window.__consentCspViolations.length<20)window.__consentCspViolations.push({directive:event.effectiveDirective,blocked:event.blockedURI.startsWith('http')?new URL(event.blockedURI).pathname:event.blockedURI});});});
   const boxes=page.locator('[data-testid="policy-checks"] input[type="checkbox"]');
   try{
    const response=await page.goto(base+path,{waitUntil:'domcontentloaded'});assert.equal(response.status(),200);
    const csp=await response.headerValue('content-security-policy');
    assert.ok(csp,'registration page must enforce CSP');
    const scriptDirective=csp.split(';').find(s=>s.trim().startsWith('script-src '))??'';
    assert.match(scriptDirective,/'nonce-[^']+'/);
    assert.ok(scriptDirective.includes("'strict-dynamic'"));
    assert.ok(!scriptDirective.includes("'unsafe-inline'"),'do not permit arbitrary inline scripts');
    await boxes.nth(2).waitFor({timeout:60000});
    assert.equal(failedScripts.length,0,'registration must not encounter failed script parsing');
   }catch(error){
    const rendered=await page.evaluate(()=>{const nonce=document.querySelector('meta[name="csp-nonce"]')?.content;return {path:location.pathname,readyState:document.readyState,form:!!document.querySelector('[data-testid^="auth-form-"]'),policyContainer:!!document.querySelector('[data-testid="policy-checks"]'),checkboxes:document.querySelectorAll('[data-testid="policy-checks"] input[type="checkbox"]').length,policyAlert:document.querySelector('[role="alert"]')?.textContent?.slice(0,180),scriptCount:document.scripts.length,matchingNonceScripts:Array.from(document.scripts).filter(script=>nonce&&script.nonce===nonce).length,inlineWithoutNonce:Array.from(document.scripts).filter(script=>!script.src&&!script.nonce).length,cspViolations:window.__consentCspViolations??[]};}).catch(()=>({evaluation:'unavailable'}));
    const failedParse=await parserEvidence();
    // Separate parser failure from hydration/data loading; never weaken consent assertions.
    const scriptInventory=await page.evaluate(()=>Array.from(document.scripts).map((script,index)=>({index,src:script.src?new URL(script.src).pathname:null,type:script.type,length:script.textContent?.length??0,noncePresent:!!script.nonce}))).catch(()=>[]);
    console.error('Registration browser diagnostics',JSON.stringify({path,rendered,diagnostics,failedParse,browserErrors,scriptInventory}));
    throw error;
   }finally{page.off('pageerror',onError);page.off('console',onConsole);page.off('requestfailed',onFailed);page.off('response',onResponse);}
   assert.equal(await boxes.count(),3);for(let i=0;i<3;i++)assert.equal(await boxes.nth(i).isChecked(),false);
   const submit=page.getByTestId('auth-submit-btn');assert.equal(await submit.isDisabled(),true);await boxes.nth(0).check();await boxes.nth(1).check();assert.equal(await submit.isDisabled(),true);await boxes.nth(2).check();assert.equal(await submit.isEnabled(),true);
   assert.equal(await page.getByRole('link',{name:'Read full policy'}).count(),3);
  }
  await cdp.detach();
  await page.goto(base+'/login');assert.equal(await page.getByTestId('policy-checks').count(),0);await page.locator('#auth-email').fill(client.email);await page.locator('#auth-password').fill(client.password);
  await page.getByTestId('auth-submit-btn').click();await page.waitForURL(/dashboard/,{timeout:60000});
  await page.reload();assert.equal(await page.getByRole('heading',{name:'Review and accept our policies',exact:true}).count(),0);assert.equal(await page.getByTestId('policy-gate').count(),0);
  assert.equal(await page.evaluate(async()=> (await fetch('/api/auth/me',{cache:'no-store'})).status),200);
  assert.deepEqual(await evidence(client.id),client.before,'browser login and reload must not change historical consent');
  const guest=await browser.newPage();
  for(const policy of current){
   const response=await guest.goto(base+'/'+policy.slug);assert.equal(response.status(),200);
   await guest.getByRole('heading',{name:policy.title,exact:true}).first().waitFor({timeout:60000});
   assert.equal(await guest.getByTestId('policy-gate').count(),0);
   assert.ok((await guest.locator('.prose').innerText()).trim().length>0,'public policy body must render');
  }
  await guest.close();
  assert.equal(polls,0);console.log('PASS real browser: separate signup confirmations; existing login/reload and public policies without gate or polling');
  const voluntary=await Promise.all([api('/api/legal',{auth:client.auth,body:{agreements:versions(current)}}),api('/api/legal',{auth:client.auth,body:{agreements:versions(current)}})]);
  assert.ok(voluntary.every(r=>r.response.status===200),JSON.stringify(voluntary.map(r=>r.data)));
  const after=await evidence(client.id);for(const field of ['acceptedTos','acceptedPrivacy']){const saved=after.policyAcceptanceHistory.filter(x=>x.field===field&&x.evidence?.version===legacy[field].version);assert.equal(saved.length,1);assert.deepEqual(saved[0].evidence,legacy[field]);}
  assert.deepEqual(await evidence(accounts.pro.id),accounts.pro.before);
  console.log('PASS voluntary version-bound acceptance preserves exact historical evidence under concurrency');
 }
}finally{if(browser)await browser.close();await mongo.close();}
