import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {MongoClient} from 'mongodb';
import {newChallenge,normalizePhone} from '../lib/account-verification.mjs';
import {isolatedTarget} from './isolated-target.mjs';

const fixture=JSON.parse(await readFile(process.env.STAGING_BROWSER_FIXTURE,'utf8'));
const {base,uri,dbName}=isolatedTarget();
assert.equal(fixture.dbName,dbName);
assert.deepEqual(Object.keys(fixture.accounts).sort(),['admin','client','pro']);

const mongo=new MongoClient(uri);
const browser=await chromium.launch({
 executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||chromium.executablePath(),
 args:['--no-sandbox'],
});
const context=await browser.newContext({viewport:{width:1440,height:1000}});
const page=await context.newPage();
const errors=[];
const checks=[];
const signupEmail=`auth-browser-${Date.now()}@staging.invalid`;
const phoneSignupEmail=`auth-browser-phone-${Date.now()}@staging.invalid`;
const signupPhone='+1 404 555 0198';
page.on('pageerror',error=>errors.push(error.message));

async function clearSession(){
 await context.clearCookies();
 await page.evaluate(()=>localStorage.clear());
}

async function reviewPolicyDisclosuresWithKeyboard(){
 const summaries=page.locator('[data-testid="policy-checks"] summary');
 const links=page.locator('[data-testid="policy-checks"] a');
 const checkboxes=page.locator('[data-testid="policy-checks"] input[type="checkbox"]');
 await checkboxes.nth(2).waitFor();
 assert.equal(await summaries.count(),3);
 assert.equal(await links.count(),3);
 assert.equal(await page.getByRole('link',{name:'Read full policy (opens in a new tab)',exact:true}).count(),3);
 assert.equal(await checkboxes.count(),3);
 await page.locator('#auth-password').focus();

 for(let i=0;i<3;i++){
  const summary=summaries.nth(i);
  const details=summary.locator('xpath=..');
  const link=links.nth(i);
  const checkbox=checkboxes.nth(i);

  await page.keyboard.press('Tab');
  assert.equal(await summary.evaluate(element=>document.activeElement===element),true);
  await page.keyboard.press('Enter');
  assert.equal(await details.evaluate(element=>element.open),true);
  assert.equal(await details.locator('.whitespace-pre-wrap').isVisible(),true);

  let reachedLink=false;
  for(let tab=0;tab<4;tab++){
   await page.keyboard.press('Tab');
   if(await link.evaluate(element=>document.activeElement===element)){
    reachedLink=true;
    break;
   }
   assert.equal(await checkbox.evaluate(element=>document.activeElement===element),false);
   assert.equal(await details.evaluate(element=>element.contains(document.activeElement)),true);
  }
  assert.equal(reachedLink,true,'The full-policy link should be reachable after reviewing the expanded text');
  assert.equal(await link.getAttribute('href'),`/${['terms','privacy','guidelines'][i]}`);
  assert.equal(await link.textContent(),'Read full policy (opens in a new tab)');
  assert.equal(await link.getAttribute('target'),'_blank');
  assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
  await page.keyboard.press('Tab');
  assert.equal(await checkbox.evaluate(element=>document.activeElement===element),true);

  let reachedSummary=false,reachedLinkInReverse=false;
  for(let tab=0;tab<4;tab++){
   await page.keyboard.press('Shift+Tab');
   if(await summary.evaluate(element=>document.activeElement===element)){
    reachedSummary=true;
    break;
   }
   if(await link.evaluate(element=>document.activeElement===element)){
    reachedLinkInReverse=true;
    continue;
   }
   assert.equal(await details.evaluate(element=>element.contains(document.activeElement)),true);
  }
  assert.equal(reachedSummary,true,'The disclosure summary should remain keyboard reachable in reverse order');
  assert.equal(reachedLinkInReverse,true,'The full-policy link should be between the disclosure and checkbox');
  await page.keyboard.press('Space');
  assert.equal(await details.evaluate(element=>element.open),false);
  await page.keyboard.press('Space');
  assert.equal(await details.evaluate(element=>element.open),true);
  await page.keyboard.press('Enter');
  assert.equal(await details.evaluate(element=>element.open),false);

  await page.keyboard.press('Tab');
  assert.equal(await link.evaluate(element=>document.activeElement===element),true);
  await page.keyboard.press('Tab');
  assert.equal(await checkbox.evaluate(element=>document.activeElement===element),true);
 }
 const policyPopupPromise=page.waitForEvent('popup');
 await links.nth(0).click();
 const policyPopup=await policyPopupPromise;
 await policyPopup.waitForLoadState('domcontentloaded');
 assert.equal(new URL(policyPopup.url()).pathname,'/terms');
 assert.equal(new URL(page.url()).pathname,'/pro/signup');
 await policyPopup.close();
 checks.push('keyboard users can expand and collapse all three policy disclosures with Enter and Space, then reach each labeled new-tab link before its checkbox; clicking a policy link opens a separate tab and keeps signup open');
}

async function reviewPolicyDisclosuresOnMobile(){
 const policySlugs=['terms','privacy','guidelines'];
 const longPolicies=policySlugs.map(slug=>({
  slug,
  title:`${slug} mobile policy`,
  version:`${slug}-mobile-v1`,
  content:[
   ...Array.from({length:24},(_,index)=>`${slug} section ${index+1}: This policy text continues across several lines so mobile readers can scroll through its complete content.`),
   `${slug}-${'unbroken'.repeat(40)}`,
   `${slug}-END-OF-POLICY`,
  ].join('\n'),
 }));
 await page.setViewportSize({width:360,height:800});
 await page.route('**/api/legal',route=>route.fulfill({
  status:200,
  contentType:'application/json',
  body:JSON.stringify({policies:longPolicies}),
 }));
 await page.goto(base+'/pro/signup');
 const summaries=page.locator('[data-testid="policy-checks"] summary');
 const links=page.locator('[data-testid="policy-checks"] a');
 const checkboxes=page.locator('[data-testid="policy-checks"] input[type="checkbox"]');
 await checkboxes.nth(2).waitFor();
 assert.equal(await summaries.count(),3);

 for(let i=0;i<policySlugs.length;i++){
  const slug=policySlugs[i];
  const summary=summaries.nth(i);
  const details=summary.locator('xpath=..');
  const content=details.locator('.whitespace-pre-wrap');
  const link=links.nth(i);
  const checkbox=checkboxes.nth(i);

  await summary.click();
  assert.equal(await details.evaluate(element=>element.open),true);
  const dimensions=await content.evaluate(element=>({
   clientWidth:element.clientWidth,
   scrollWidth:element.scrollWidth,
   clientHeight:element.clientHeight,
   scrollHeight:element.scrollHeight,
   text:element.textContent,
  }));
  assert.ok(dimensions.scrollHeight>dimensions.clientHeight,'Long policy text should scroll vertically');
  assert.ok(dimensions.scrollWidth<=dimensions.clientWidth,'Policy text should not overflow horizontally');
  assert.ok(dimensions.text.includes(`${slug}-END-OF-POLICY`),'The complete policy text should be present');
  await content.evaluate(element=>{element.scrollTop=element.scrollHeight;});
  assert.equal(await content.evaluate(element=>element.scrollTop+element.clientHeight>=element.scrollHeight),true);
  assert.ok(await link.isVisible());

  await summary.focus();
  let reachedLink=false;
  for(let tab=0;tab<4;tab++){
   await page.keyboard.press('Tab');
   if(await link.evaluate(element=>document.activeElement===element)){
    reachedLink=true;
    break;
   }
   assert.equal(await checkbox.evaluate(element=>document.activeElement===element),false);
   assert.equal(await details.evaluate(element=>element.contains(document.activeElement)),true);
  }
  assert.equal(reachedLink,true,'The policy link should remain reachable after scrolling the full text');
  await page.keyboard.press('Tab');
  assert.equal(await checkbox.evaluate(element=>document.activeElement===element),true);
  assert.equal(await checkbox.isVisible(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
 }

 for(let i=0;i<policySlugs.length;i++)await summaries.nth(i).click();
 await page.unroute('**/api/legal');
 await page.setViewportSize({width:1440,height:1000});
 checks.push('all three policy disclosures expand and scroll at a 360px viewport without horizontal overflow, and their links and consent checkboxes remain reachable');
}

async function signIn(account,path,destination,redirect,expectedSearch=''){
 const loginUrl=new URL(path,base);
 if(redirect)loginUrl.searchParams.set('redirect',redirect);
 await page.goto(loginUrl.toString());
 await page.locator('#auth-email').fill(account.email);
 await page.locator('#auth-password').fill(account.password);
 await page.getByTestId('auth-submit-btn').click();
 const appOrigin=new URL(base).origin;
 await page.waitForURL(url=>url.origin===appOrigin&&url.pathname===destination&&url.search===expectedSearch,{timeout:30000});
 assert.equal(new URL(page.url()).origin,appOrigin);
 const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('pl_user')||'null'));
 assert.equal(stored?.email,account.email);
 assert.ok((await context.cookies()).some(cookie=>cookie.name==='pl_access_token'&&cookie.value));
 await clearSession();
}

async function acceptPolicies(){
 const checkboxes=page.locator('[data-testid="policy-checks"] input[type="checkbox"]');
 await checkboxes.nth(2).waitFor();
 assert.equal(await checkboxes.count(),3);
 assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
 await page.locator('#auth-password').focus();
 for(let i=0;i<3;i++){
  const controls=[
   page.locator('[data-testid="policy-checks"] summary').nth(i),
   page.locator('[data-testid="policy-checks"] a').nth(i),
   checkboxes.nth(i),
  ];
  for(const control of controls){
   await page.keyboard.press('Tab');
   assert.equal(await control.evaluate(element=>document.activeElement===element),true);
  }
  await page.keyboard.press('Space');
  assert.equal(await checkboxes.nth(i).isChecked(),true);
  assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),i<2);
 }
 await page.keyboard.press('Tab');
 assert.equal(await page.getByTestId('auth-submit-btn').evaluate(element=>document.activeElement===element),true);
 return checkboxes;
}

try{
 await mongo.connect();

 await page.route('**/api/auth/login',route=>route.fulfill({
  status:401,contentType:'application/json',body:JSON.stringify({error:'Invalid credentials'}),
 }));
 await page.goto(base+'/login');
 await page.locator('#auth-email').fill(fixture.accounts.client.email);
 await page.locator('#auth-password').fill('incorrect-password');
 await page.getByTestId('auth-submit-btn').click();
 await page.getByText('Invalid credentials',{exact:true}).waitFor();
 assert.equal(new URL(page.url()).pathname,'/login');
 assert.equal(await page.evaluate(()=>localStorage.getItem('pl_user')),null);
 assert.equal((await context.cookies()).some(cookie=>cookie.name==='pl_access_token'&&cookie.value),false);
 await page.unroute('**/api/auth/login');
 checks.push('failed sign-in displays the server error and keeps the browser signed out');

 await signIn(fixture.accounts.client,'/login','/client/dashboard');
 await signIn(fixture.accounts.pro,'/pro/login','/pro/dashboard');
 await signIn(fixture.accounts.admin,'/admin/login','/admin/dashboard');
 checks.push('client, professional and admin sign-in pages accept valid accounts and route by role');

 await signIn(fixture.accounts.client,'/login','/client/profile','/client/profile?source=login','?source=login');
 await signIn(fixture.accounts.client,'/login','/client/dashboard','https://external.invalid/leave-app');
 await signIn(fixture.accounts.client,'/login','/client/dashboard','//external.invalid/leave-app');
 checks.push('sign-in honors an in-app redirect and sends external or protocol-relative redirects to the client dashboard');

 let signupRequests=0,signupPayload;
 await page.route('**/api/auth/signup',async route=>{
  signupRequests++;
  signupPayload=route.request().postDataJSON();
  await route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'Registration failed'})});
 });
 await page.goto(base+'/pro/signup');
 await clearSession();
 assert.equal(await page.getByTestId('auth-business-input').count(),1);
 assert.equal(await page.getByTestId('auth-zip-input').count(),1);
 await reviewPolicyDisclosuresWithKeyboard();
 await reviewPolicyDisclosuresOnMobile();
 await acceptPolicies();
 await page.getByTestId('auth-submit-btn').click();
 await page.getByText('Email & password required',{exact:true}).waitFor();
 assert.equal(signupRequests,0);
 assert.equal(new URL(page.url()).pathname,'/pro/signup');

 await page.getByTestId('auth-business-input').fill('Browser Test Services');
 await page.getByTestId('auth-zip-input').fill('30309');
 await page.locator('#auth-email').fill('signup-server-error@staging.invalid');
 await page.locator('#auth-password').fill('staging-password');
 await page.getByTestId('auth-submit-btn').click();
 await page.getByText('Registration failed',{exact:true}).waitFor();
 assert.equal(signupRequests,1);
 assert.equal(signupPayload.role,'pro');
 assert.equal(signupPayload.businessName,'Browser Test Services');
 assert.equal(signupPayload.zip,'30309');
 assert.equal(new URL(page.url()).pathname,'/pro/signup');
 assert.equal(await page.evaluate(()=>localStorage.getItem('pl_user')),null);
 assert.equal((await context.cookies()).some(cookie=>cookie.name==='pl_access_token'&&cookie.value),false);
 await page.unroute('**/api/auth/signup');
 checks.push('professional signup requires credentials and policies, submits role-specific fields, and stays signed out on server errors');

  let policyRevision=0,staleSignupRequests=0;
  const stalePolicyVersions={terms:'terms-v1',privacy:'privacy-v1',guidelines:'guidelines-v1'};
  const currentPolicyVersions={terms:'terms-v2',privacy:'privacy-v2',guidelines:'guidelines-v2'};
  await page.route('**/api/legal*',async route=>{
   policyRevision++;
   const versions=policyRevision===1?stalePolicyVersions:currentPolicyVersions;
   await route.fulfill({
    status:200,
    contentType:'application/json',
    body:JSON.stringify({policies:Object.entries(versions).map(([slug,version])=>({
     slug,title:`${slug} ${policyRevision===1?'Previous':'Current'}`,version,content:`${slug} policy ${version}`,
    }))}),
   });
  });
  const staleSignupPayloads=[];
  await page.route('**/api/auth/signup',async route=>{
   staleSignupRequests++;
   staleSignupPayloads.push(route.request().postDataJSON());
   await route.fulfill(staleSignupRequests===1
    ?{status:409,contentType:'application/json',body:JSON.stringify({error:'Review and accept all three current policies before signing up',code:'POLICY_ACCEPTANCE_REQUIRED'})}
    :{status:409,contentType:'application/json',body:JSON.stringify({error:'email already registered'})});
  });
  await page.goto(base+'/pro/signup');
  await page.locator('[data-testid="policy-checks"] input[type="checkbox"]').nth(2).waitFor();
  await page.getByTestId('auth-name-input').fill('Browser Test Pro');
  await page.getByTestId('auth-business-input').fill('Current Policy Services');
  await page.getByTestId('auth-zip-input').fill('30309');
  await page.getByTestId('auth-referral-input').fill('PRO-TEST');
  await page.locator('#auth-email').fill('stale-policy-pro@staging.invalid');
  await page.locator('#auth-password').fill('staging-password');
  await acceptPolicies();
  await page.getByTestId('auth-submit-btn').click();
  await page.getByText('Review and accept all three current policies before signing up',{exact:true}).waitFor();
  assert.equal(staleSignupRequests,1);
  assert.deepEqual(staleSignupPayloads[0].agreements,stalePolicyVersions);
  assert.equal(policyRevision,2);
  for(const slug of Object.keys(currentPolicyVersions)){
   await page.locator('[data-testid="policy-checks"] summary').filter({hasText:`${slug} Current`}).waitFor();
  }
  const stalePolicyCheckboxes=page.locator('[data-testid="policy-checks"] input[type="checkbox"]');
  assert.equal(await stalePolicyCheckboxes.count(),3);
  for(let i=0;i<3;i++)assert.equal(await stalePolicyCheckboxes.nth(i).isChecked(),false);
  assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
  assert.equal(await page.getByTestId('auth-name-input').inputValue(),'Browser Test Pro');
  assert.equal(await page.getByTestId('auth-business-input').inputValue(),'Current Policy Services');
  assert.equal(await page.getByTestId('auth-zip-input').inputValue(),'30309');
  assert.equal(await page.getByTestId('auth-referral-input').inputValue(),'PRO-TEST');
  assert.equal(await page.locator('#auth-email').inputValue(),'stale-policy-pro@staging.invalid');
  assert.equal(await page.locator('#auth-password').inputValue(),'staging-password');
  await acceptPolicies();
  await page.getByTestId('auth-submit-btn').click();
  await page.getByText('email already registered',{exact:true}).waitFor();
  assert.equal(staleSignupRequests,2);
  assert.equal(policyRevision,2);
  assert.deepEqual(staleSignupPayloads[1].agreements,currentPolicyVersions);
  assert.equal(staleSignupPayloads[1].name,'Browser Test Pro');
  assert.equal(staleSignupPayloads[1].email,'stale-policy-pro@staging.invalid');
  assert.equal(staleSignupPayloads[1].businessName,'Current Policy Services');
  assert.equal(staleSignupPayloads[1].zip,'30309');
  assert.equal(staleSignupPayloads[1].referralCode,'PRO-TEST');
  for(let i=0;i<3;i++)assert.equal(await stalePolicyCheckboxes.nth(i).isChecked(),true);
  assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),false);
  await page.unroute('**/api/legal*');
  await page.unroute('**/api/auth/signup');
  checks.push('stale-policy signup reloads current versions, resets consent, retains pro details, and leaves unrelated conflicts unchanged');

   let clientPolicyRevision=0,clientStaleSignupRequests=0;
   const clientStalePolicyVersions={terms:'client-terms-v1',privacy:'client-privacy-v1',guidelines:'client-guidelines-v1'};
   const clientCurrentPolicyVersions={terms:'client-terms-v2',privacy:'client-privacy-v2',guidelines:'client-guidelines-v2'};
   await page.route('**/api/legal*',async route=>{
    clientPolicyRevision++;
    const versions=clientPolicyRevision===1?clientStalePolicyVersions:clientCurrentPolicyVersions;
    await route.fulfill({
     status:200,
     contentType:'application/json',
     body:JSON.stringify({policies:Object.entries(versions).map(([slug,version])=>({
      slug,title:`${slug} ${clientPolicyRevision===1?'Previous':'Current'}`,version,content:`${slug} policy ${version}`,
     }))}),
    });
   });
   const clientStaleSignupPayloads=[];
   await page.route('**/api/auth/signup',async route=>{
    clientStaleSignupRequests++;
    clientStaleSignupPayloads.push(route.request().postDataJSON());
    await route.fulfill(clientStaleSignupRequests===1
     ?{status:409,contentType:'application/json',body:JSON.stringify({error:'Review and accept all three current policies before signing up',code:'POLICY_ACCEPTANCE_REQUIRED'})}
     :{status:409,contentType:'application/json',body:JSON.stringify({error:'email already registered'})});
   });
   await page.goto(base+'/signup');
   await page.locator('[data-testid="policy-checks"] input[type="checkbox"]').nth(2).waitFor();
   await page.getByTestId('auth-name-input').fill('Browser Test Client');
   await page.locator('#auth-email').fill('stale-policy-client@staging.invalid');
   await page.locator('#auth-password').fill('staging-password');
   await page.locator('#auth-phone').fill('+1 404 555 0199');
   await acceptPolicies();
   await page.getByTestId('auth-submit-btn').click();
   await page.getByText('Review and accept all three current policies before signing up',{exact:true}).waitFor();
   assert.equal(clientStaleSignupRequests,1);
   assert.deepEqual(clientStaleSignupPayloads[0].agreements,clientStalePolicyVersions);
   assert.equal(clientPolicyRevision,2);
   for(const slug of Object.keys(clientCurrentPolicyVersions)){
    await page.locator('[data-testid="policy-checks"] summary').filter({hasText:`${slug} Current`}).waitFor();
   }
   const clientStalePolicyCheckboxes=page.locator('[data-testid="policy-checks"] input[type="checkbox"]');
   assert.equal(await clientStalePolicyCheckboxes.count(),3);
   for(let i=0;i<3;i++)assert.equal(await clientStalePolicyCheckboxes.nth(i).isChecked(),false);
   assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
   assert.equal(await page.getByTestId('auth-name-input').inputValue(),'Browser Test Client');
   assert.equal(await page.locator('#auth-email').inputValue(),'stale-policy-client@staging.invalid');
   assert.equal(await page.locator('#auth-phone').inputValue(),'+1 404 555 0199');
   assert.equal(await page.locator('#auth-password').inputValue(),'staging-password');
   await page.getByTestId('auth-form-client-signup').evaluate(form=>form.requestSubmit());
   assert.equal(clientStaleSignupRequests,1);
   await acceptPolicies();
   await page.getByTestId('auth-submit-btn').click();
   await page.getByText('email already registered',{exact:true}).waitFor();
   assert.equal(clientStaleSignupRequests,2);
   assert.equal(clientPolicyRevision,2);
   assert.deepEqual(clientStaleSignupPayloads[1].agreements,clientCurrentPolicyVersions);
   assert.equal(clientStaleSignupPayloads[1].role,'client');
   assert.equal(clientStaleSignupPayloads[1].name,'Browser Test Client');
   assert.equal(clientStaleSignupPayloads[1].email,'stale-policy-client@staging.invalid');
   assert.equal(clientStaleSignupPayloads[1].phone,'+1 404 555 0199');
   await page.unroute('**/api/legal*');
   await page.unroute('**/api/auth/signup');
   checks.push('stale-policy client signup reloads current versions, resets consent, retains name, email and phone, and resubmits them');

  let timedOutPolicyRequests=0,releaseLatePolicyRequest,markLatePolicyResponseSettled;
  const latePolicyResponseSettled=new Promise(resolve=>{markLatePolicyResponseSettled=resolve;});
  await page.route('**/api/legal*',async route=>{
   timedOutPolicyRequests++;
   if(timedOutPolicyRequests===1){
     await new Promise(resolve=>{releaseLatePolicyRequest=resolve;});
     try{
      await route.fulfill({
       status:200,
       contentType:'application/json',
       body:JSON.stringify({policies:[
        {slug:'terms',title:'Terms of Service Previous',version:'terms-timeout-old',content:'Old Terms'},
        {slug:'privacy',title:'Privacy Policy Previous',version:'privacy-timeout-old',content:'Old Privacy'},
        {slug:'guidelines',title:'Community Guidelines Previous',version:'guidelines-timeout-old',content:'Old Guidelines'},
       ]}),
      });
     }catch{}finally{
      markLatePolicyResponseSettled();
     }
     return;
    }
    await route.fulfill({
     status:200,
     contentType:'application/json',
     body:JSON.stringify({policies:[
      {slug:'terms',title:'Terms of Service Current',version:'terms-timeout-v1',content:'Terms'},
      {slug:'privacy',title:'Privacy Policy Current',version:'privacy-timeout-v1',content:'Privacy'},
      {slug:'guidelines',title:'Community Guidelines Current',version:'guidelines-timeout-v1',content:'Guidelines'},
     ]}),
    });
  });
  await page.goto(base+'/pro/signup');
  await page.getByRole('alert').filter({hasText:'Policies took too long to load. Retry before signing up.'}).waitFor({timeout:20000});
  assert.equal(timedOutPolicyRequests,1);
  assert.equal(typeof releaseLatePolicyRequest,'function');
  assert.equal(await page.getByTestId('policy-retry-btn').isVisible(),true);
  assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
  await page.getByTestId('auth-name-input').fill('Timeout Test Pro');
  await page.getByTestId('auth-business-input').fill('Retry Services');
  await page.getByTestId('auth-zip-input').fill('30309');
  await page.getByTestId('auth-referral-input').fill('PRO-RETRY');
  await page.locator('#auth-email').fill('policy-timeout@staging.invalid');
  await page.locator('#auth-password').fill('staging-password');
  await page.getByTestId('policy-retry-btn').click();
  await page.locator('[data-testid="policy-checks"] summary').filter({hasText:'Terms of Service Current'}).waitFor();
  assert.equal(timedOutPolicyRequests,2);
  assert.equal(await page.getByRole('alert').filter({hasText:'Policies took too long to load. Retry before signing up.'}).count(),0);
  const retryPolicyCheckboxes=await acceptPolicies();
  releaseLatePolicyRequest();
  await latePolicyResponseSettled;
  await page.locator('[data-testid="policy-checks"] summary').filter({hasText:'Terms of Service Current'}).waitFor();
  assert.equal(await page.locator('[data-testid="policy-checks"] summary').filter({hasText:'Previous'}).count(),0);
  for(let i=0;i<3;i++)assert.equal(await retryPolicyCheckboxes.nth(i).isChecked(),true);
  assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),false);
  assert.equal(await page.getByTestId('auth-name-input').inputValue(),'Timeout Test Pro');
  assert.equal(await page.getByTestId('auth-business-input').inputValue(),'Retry Services');
  assert.equal(await page.getByTestId('auth-zip-input').inputValue(),'30309');
  assert.equal(await page.getByTestId('auth-referral-input').inputValue(),'PRO-RETRY');
  assert.equal(await page.locator('#auth-email').inputValue(),'policy-timeout@staging.invalid');
  assert.equal(await page.locator('#auth-password').inputValue(),'staging-password');
  await page.unroute('**/api/legal*');
  checks.push('a delayed policy response after timeout cannot replace retry policies or reset accepted consent');

 let policyRequests=0,allowPolicyRecovery=false;
 await page.route('**/api/legal*',async route=>{
  policyRequests++;
  if(!allowPolicyRecovery){
   await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Policies temporarily unavailable. Please retry.'})});
   return;
  }
  await route.continue();
 });
 await page.goto(base+'/signup');
 await page.getByRole('alert').filter({hasText:'Policies unavailable or incomplete. Retry before signing up.'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Retry',exact:true}).isVisible(),true);
 assert.equal(await page.getByTestId('policy-retry-btn').isEnabled(),true);
 assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
 assert.equal(await page.locator('[data-testid="policy-checks"] input[type="checkbox"]').count(),0);
 await page.locator('[data-testid="auth-name-input"]').fill('Browser Test Client');
 await page.locator('#auth-email').fill(signupEmail);
 await page.locator('#auth-password').fill('staging-password');
 await page.locator('#auth-phone').fill('+14045550123');

 for(const [failedRetry,key] of [[1,'Enter'],[2,'Space']]){
  const failedResponse=page.waitForResponse(response=>
   response.url().includes('/api/legal')&&response.status()===503);
  await page.locator('#auth-password').focus();
  await page.keyboard.press('Tab');
  assert.equal(
   await page.getByTestId('policy-retry-btn').evaluate(element=>document.activeElement===element),
   true,
   'Retry should be reachable by tabbing from the password field',
  );
  await page.keyboard.press(key);
  await failedResponse;
  await page.waitForFunction(()=>{
   const retry=document.querySelector('[data-testid="policy-retry-btn"]');
   return retry&&!retry.disabled;
  });
  assert.equal(policyRequests,failedRetry+1);
  assert.equal(await page.getByTestId('policy-retry-btn').isEnabled(),true);
  assert.equal(await page.getByRole('alert').filter({hasText:'Policies unavailable or incomplete. Retry before signing up.'}).isVisible(),true);
  assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
  assert.equal(await page.locator('[data-testid="policy-checks"] input[type="checkbox"]').count(),0);
 }

 allowPolicyRecovery=true;
 const recoveredResponse=page.waitForResponse(response=>
  response.url().includes('/api/legal')&&response.status()===200);
 await page.locator('#auth-password').focus();
 await page.keyboard.press('Tab');
 assert.equal(
  await page.getByTestId('policy-retry-btn').evaluate(element=>document.activeElement===element),
  true,
  'Retry should remain reachable by keyboard for recovery',
 );
 await page.keyboard.press('Enter');
 await recoveredResponse;
 await page.locator('[data-testid="policy-checks"] input[type="checkbox"]').nth(2).waitFor();
 assert.equal(policyRequests,4);
 assert.equal(await page.getByRole('alert').filter({hasText:'Policies unavailable or incomplete. Retry before signing up.'}).count(),0);
 for(const title of ['Terms of Service','Privacy Policy','Community Guidelines']){
  assert.equal(await page.locator('[data-testid="policy-checks"] summary').filter({hasText:title}).count(),1);
 }
 assert.equal(await page.locator('[data-testid="auth-name-input"]').inputValue(),'Browser Test Client');
 assert.equal(await page.locator('#auth-email').inputValue(),signupEmail);
 assert.equal(await page.locator('#auth-password').inputValue(),'staging-password');
 assert.equal(await page.locator('#auth-phone').inputValue(),'+14045550123');
 const recoveredKeyboardRetryCheckboxes=page.locator('[data-testid="policy-checks"] input[type="checkbox"]');
 assert.equal(await recoveredKeyboardRetryCheckboxes.count(),3);
 assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
 for(let i=0;i<3;i++)assert.equal(await recoveredKeyboardRetryCheckboxes.nth(i).isChecked(),false);
 await acceptPolicies();
 assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),false);
 await page.unroute('**/api/legal*');
 checks.push('keyboard users can tab to and activate Retry with Enter or Space; recovered policies keep signup disabled until all three are accepted');

 let incompletePolicyRequests=0,incompleteSignupRequests=0;
 await page.route('**/api/legal*',async route=>{
  incompletePolicyRequests++;
  const policies=incompletePolicyRequests===1
   ?[
    {slug:'terms',title:'Terms of Service Current',version:'terms-incomplete-v1',content:'Terms'},
    {slug:'privacy',title:'Privacy Policy Current',version:'privacy-incomplete-v1',content:'Privacy'},
   ]
   :[
    {slug:'terms',title:'Terms of Service Recovered',version:'terms-recovered-v1',content:'Terms'},
    {slug:'privacy',title:'Privacy Policy Recovered',version:'privacy-recovered-v1',content:'Privacy'},
    {slug:'guidelines',title:'Community Guidelines Recovered',version:'guidelines-recovered-v1',content:'Guidelines'},
   ];
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({policies})});
 });
 await page.route('**/api/auth/signup',async route=>{
  incompleteSignupRequests++;
  await route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'Signup should remain blocked'})});
 });
 await page.goto(base+'/signup');
 await page.getByRole('alert').filter({hasText:'Policies unavailable or incomplete. Retry before signing up.'}).waitFor();
 assert.equal(incompletePolicyRequests,1);
 assert.equal(await page.getByRole('button',{name:'Retry',exact:true}).isVisible(),true);
 assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
 assert.equal(await page.locator('[data-testid="policy-checks"] input[type="checkbox"]').count(),0);
 await page.locator('[data-testid="auth-name-input"]').fill('Incomplete Policy Client');
 await page.locator('#auth-email').fill('incomplete-policy@staging.invalid');
 await page.locator('#auth-password').fill('staging-password');
 await page.locator('#auth-phone').fill('+14045550124');
 await page.getByTestId('policy-retry-btn').click();
 for(const title of ['Terms of Service Recovered','Privacy Policy Recovered','Community Guidelines Recovered']){
  await page.locator('[data-testid="policy-checks"] summary').filter({hasText:title}).waitFor();
 }
 assert.equal(incompletePolicyRequests,2);
 const recoveredPolicyCheckboxes=page.locator('[data-testid="policy-checks"] input[type="checkbox"]');
 assert.equal(await recoveredPolicyCheckboxes.count(),3);
 assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
 assert.equal(await page.locator('[data-testid="auth-name-input"]').inputValue(),'Incomplete Policy Client');
 assert.equal(await page.locator('#auth-email').inputValue(),'incomplete-policy@staging.invalid');
 assert.equal(await page.locator('#auth-password').inputValue(),'staging-password');
 assert.equal(await page.locator('#auth-phone').inputValue(),'+14045550124');
 assert.equal(incompleteSignupRequests,0);
 await page.unroute('**/api/legal*');
 await page.unroute('**/api/auth/signup');
 checks.push('incomplete policy responses keep signup blocked with a retry control; recovery loads all three policies and preserves client details');

  let incompleteProPolicyRequests=0,incompleteProSignupRequests=0,incompleteProSignupPayload;
  const incompleteProCurrentPolicyVersions={
   terms:'pro-terms-current-v1',
   privacy:'pro-privacy-current-v1',
   guidelines:'pro-guidelines-current-v1',
  };
  await page.route('**/api/legal*',async route=>{
   incompleteProPolicyRequests++;
   const versions=incompleteProPolicyRequests===1
    ?{terms:'pro-terms-incomplete-v1',privacy:'pro-privacy-incomplete-v1'}
    :incompleteProCurrentPolicyVersions;
   const policies=Object.entries(versions).map(([slug,version])=>({
    slug,
    title:`${slug} ${incompleteProPolicyRequests===1?'Incomplete':'Current'}`,
    version,
    content:`${slug} policy ${version}`,
   }));
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({policies})});
  });
  await page.route('**/api/auth/signup',async route=>{
   incompleteProSignupRequests++;
   incompleteProSignupPayload=route.request().postDataJSON();
   await route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'Professional signup reached after policy acceptance'})});
  });
  await page.goto(base+'/pro/signup');
  await page.getByRole('alert').filter({hasText:'Policies unavailable or incomplete. Retry before signing up.'}).waitFor();
  assert.equal(incompleteProPolicyRequests,1);
  assert.equal(await page.locator('[data-testid="policy-checks"] input[type="checkbox"]').count(),0);
  assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
  await page.getByTestId('auth-name-input').fill('Incomplete Policy Pro');
  await page.getByTestId('auth-business-input').fill('Retry Professional Services');
  await page.getByTestId('auth-zip-input').fill('30309');
  await page.getByTestId('auth-referral-input').fill('PRO-RETRY');
  await page.locator('#auth-email').fill('incomplete-policy-pro@staging.invalid');
  await page.locator('#auth-password').fill('staging-password');
  await page.getByTestId('auth-form-pro-signup').evaluate(form=>form.requestSubmit());
  assert.equal(incompleteProSignupRequests,0);
  await page.getByTestId('policy-retry-btn').click();
  for(const slug of Object.keys(incompleteProCurrentPolicyVersions)){
   await page.locator('[data-testid="policy-checks"] summary').filter({hasText:`${slug} Current`}).waitFor();
  }
  assert.equal(incompleteProPolicyRequests,2);
  const recoveredProPolicyCheckboxes=page.locator('[data-testid="policy-checks"] input[type="checkbox"]');
  assert.equal(await recoveredProPolicyCheckboxes.count(),3);
  assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
  assert.equal(await page.getByTestId('auth-name-input').inputValue(),'Incomplete Policy Pro');
  assert.equal(await page.getByTestId('auth-business-input').inputValue(),'Retry Professional Services');
  assert.equal(await page.getByTestId('auth-zip-input').inputValue(),'30309');
  assert.equal(await page.getByTestId('auth-referral-input').inputValue(),'PRO-RETRY');
  assert.equal(await page.locator('#auth-email').inputValue(),'incomplete-policy-pro@staging.invalid');
  assert.equal(await page.locator('#auth-password').inputValue(),'staging-password');
  await page.getByTestId('auth-form-pro-signup').evaluate(form=>form.requestSubmit());
  assert.equal(incompleteProSignupRequests,0);
  const acceptedProPolicyCheckboxes=await acceptPolicies();
  for(let i=0;i<3;i++)assert.equal(await acceptedProPolicyCheckboxes.nth(i).isChecked(),true);
  assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),false);
  await page.getByTestId('auth-submit-btn').click();
  await page.getByText('Professional signup reached after policy acceptance',{exact:true}).waitFor();
  assert.equal(incompleteProSignupRequests,1);
  assert.equal(incompleteProSignupPayload.role,'pro');
  assert.equal(incompleteProSignupPayload.name,'Incomplete Policy Pro');
  assert.equal(incompleteProSignupPayload.email,'incomplete-policy-pro@staging.invalid');
  assert.equal(incompleteProSignupPayload.password,'staging-password');
  assert.equal(incompleteProSignupPayload.zip,'30309');
  assert.equal(incompleteProSignupPayload.businessName,'Retry Professional Services');
  assert.equal(incompleteProSignupPayload.referralCode,'PRO-RETRY');
  assert.deepEqual(incompleteProSignupPayload.agreements,incompleteProCurrentPolicyVersions);
  await page.unroute('**/api/legal*');
  await page.unroute('**/api/auth/signup');
  checks.push('incomplete professional policy responses keep signup blocked; retry loads three current policies, retains all signup details, and submits only after all policies are accepted');

 const invalidPolicyCases=[
  {
   name:'duplicate policy',
   policies:[
    {slug:'terms',title:'Terms of Service',version:'terms-invalid-v1',content:'Terms'},
    {slug:'privacy',title:'Privacy Policy',version:'privacy-invalid-v1',content:'Privacy'},
    {slug:'terms',title:'Duplicate Terms',version:'terms-duplicate-v1',content:'Duplicate'},
   ],
  },
  {
   name:'missing policy',
   policies:[
    {slug:'terms',title:'Terms of Service',version:'terms-missing-v1',content:'Terms'},
    {slug:'privacy',title:'Privacy Policy',version:'privacy-missing-v1',content:'Privacy'},
   ],
  },
  {
   name:'missing required policy field',
   policies:[
    {slug:'terms',title:'Terms of Service',version:'terms-field-v1',content:'Terms'},
    {slug:'privacy',version:'privacy-field-v1',content:'Privacy'},
    {slug:'guidelines',title:'Community Guidelines',version:'guidelines-field-v1',content:'Guidelines'},
   ],
  },
  {
   name:'unusable policy entry',
   policies:[
    {slug:'terms',title:'Terms of Service',version:'terms-unusable-v1',content:'Terms'},
    {slug:'privacy',title:'Privacy Policy',version:42,content:'   '},
    {slug:'guidelines',title:'Community Guidelines',version:'guidelines-unusable-v1',content:'Guidelines'},
   ],
  },
 ];
 let invalidSignupRequests=0;
 await page.route('**/api/auth/signup',async route=>{
  invalidSignupRequests++;
  await route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'Invalid policy data must block signup'})});
 });
 for(const [caseIndex,testCase] of invalidPolicyCases.entries()){
  let casePolicyRequests=0;
  await page.route('**/api/legal*',async route=>{
   casePolicyRequests++;
   const policies=casePolicyRequests===1?testCase.policies:[
    {slug:'terms',title:'Terms of Service Recovered',version:`terms-recovered-${caseIndex}`,content:'Terms'},
    {slug:'privacy',title:'Privacy Policy Recovered',version:`privacy-recovered-${caseIndex}`,content:'Privacy'},
    {slug:'guidelines',title:'Community Guidelines Recovered',version:`guidelines-recovered-${caseIndex}`,content:'Guidelines'},
   ];
   await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({policies})});
  });
  await page.goto(base+'/signup');
  await page.getByRole('alert').filter({hasText:'Policies unavailable or incomplete. Retry before signing up.'}).waitFor();
  assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
  assert.equal(await page.locator('[data-testid="policy-checks"] input[type="checkbox"]').count(),0);
  assert.equal(await page.getByTestId('policy-retry-btn').isVisible(),true);
  await page.locator('[data-testid="auth-name-input"]').fill('Invalid Policy Client');
  await page.locator('#auth-email').fill(`invalid-policy-${caseIndex}@staging.invalid`);
  await page.locator('#auth-password').fill('staging-password');
  await page.getByTestId('auth-form-client-signup').evaluate(form=>form.requestSubmit());
  assert.equal(invalidSignupRequests,0,`${testCase.name} must not submit signup`);
  assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
  await page.getByTestId('policy-retry-btn').click();
  for(const title of ['Terms of Service Recovered','Privacy Policy Recovered','Community Guidelines Recovered']){
   await page.locator('[data-testid="policy-checks"] summary').filter({hasText:title}).waitFor();
  }
  assert.equal(casePolicyRequests,2);
  assert.equal(await page.getByRole('alert').filter({hasText:'Policies unavailable or incomplete. Retry before signing up.'}).count(),0);
  assert.equal(await page.locator('[data-testid="policy-checks"] input[type="checkbox"]').count(),3);
  assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
  assert.equal(await page.locator('[data-testid="auth-name-input"]').inputValue(),'Invalid Policy Client');
  await page.unroute('**/api/legal*');
 }
 await page.unroute('**/api/auth/signup');
 checks.push('duplicate, missing and unusable policy entries hide consent controls, block signup and offer a working retry');

 await page.goto(base+'/signup');
 await page.locator('[data-testid="policy-checks"] input[type="checkbox"]').nth(2).waitFor();
 await page.locator('[data-testid="auth-name-input"]').fill('Browser Test Client');
 await page.locator('#auth-email').fill(signupEmail);
 await page.locator('#auth-password').fill('staging-password');
 assert.equal(await page.locator('#auth-phone').inputValue(),'');
 await acceptPolicies();
 const submitted=page.waitForResponse(response=>
  response.url().endsWith('/api/auth/signup')&&response.request().method()==='POST',
 );
 await page.keyboard.press('Enter');
 const signupResponse=await submitted;
 assert.equal(signupResponse.status(),200);
 const signupResult=await signupResponse.json();
 await page.waitForURL(url=>new URL(url).pathname==='/client/dashboard',{timeout:30000});
 const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('pl_user')||'null'));
 assert.equal(stored?.email,signupEmail);
 assert.equal(stored?.role,'client');
  const D=mongo.db(dbName);
  const created=await D.collection('users').findOne({email:signupEmail});
 assert.ok(created);
 assert.equal(created.role,'client');
 assert.equal(Object.hasOwn(created,'phone'),false);
 assert.equal(Object.hasOwn(signupResult.user,'phone'),false);
 assert.equal(signupResult.profile.phone,'');
  const clientProfile=await D.collection('client_profiles').findOne({userId:created.id});
 assert.ok(clientProfile);
 assert.equal(clientProfile.phone,'');
 assert.equal(created.policyAcceptanceHistory?.length,3);
 checks.push('client signup succeeds with a blank phone, leaves phone off the user record, stores an empty profile phone, records policies, and redirects to the dashboard');

  const verificationCard=page.getByTestId('account-verification');
  await verificationCard.locator('#verify-phone').waitFor();
  assert.equal(await verificationCard.locator('#verify-phone').inputValue(),'');
  const emailFields=['verifiedEmail','verifiedEmailAt','verifiedEmailDestination'];
  const originalEmailFields=Object.fromEntries(emailFields
   .filter(field=>Object.hasOwn(created,field))
   .map(field=>[field,created[field]]));
  await verificationCard.getByText('Email address — Not verified',{exact:true}).waitFor();
  let failedEmailSendRequests=0;
  await page.route('**/api/auth/verification',async route=>{
   if(route.request().method()==='POST'&&route.request().postDataJSON()?.channel==='email'&&route.request().postDataJSON()?.action==='send'){
    failedEmailSendRequests++;
    return route.fulfill({
     status:503,
     contentType:'application/json',
     body:JSON.stringify({error:'Email delivery is temporarily unavailable.',code:'EMAIL_PROVIDER_UNAVAILABLE'}),
    });
   }
   return route.continue();
  });
  const failedEmailRequest=page.waitForResponse(response=>
   response.url().endsWith('/api/auth/verification')&&
   response.request().method()==='POST'&&
   response.request().postDataJSON()?.channel==='email'&&
   response.request().postDataJSON()?.action==='send',
  );
  const emailControls=verificationCard.locator('#verify-email').locator('xpath=..');
  await emailControls.getByRole('button',{name:'Send verification code'}).click();
  assert.equal((await failedEmailRequest).status(),503);
  await verificationCard.getByRole('alert').filter({hasText:'Email delivery is temporarily unavailable.'}).waitFor();
  await verificationCard.getByText('Email address — Not verified',{exact:true}).waitFor();
  assert.equal(await verificationCard.locator('#code-email').count(),0);
  assert.equal(await verificationCard.getByRole('status').count(),0);
  assert.equal(failedEmailSendRequests,1);
  const failedRequestUser=await D.collection('users').findOne({_id:created._id});
  assert.equal(failedRequestUser?.verifiedEmail??false,false);
  assert.equal(failedRequestUser?.email,created.email);
  assert.deepEqual(Object.fromEntries(emailFields
   .filter(field=>Object.hasOwn(failedRequestUser,field))
   .map(field=>[field,failedRequestUser[field]])),originalEmailFields);
  assert.equal(await D.collection('account_verifications').countDocuments({accountEmail:created.email}),0);
  await page.unroute('**/api/auth/verification');
  checks.push('failed email code request shows the API error, leaves the address unverified, and does not reveal a code field or call email delivery');

  let phoneVerificationCode,interceptedEmailSends=0,interceptedEmailConfirms=0;
  const normalizedPhone='+14045550199';
  // Isolated delivery sink: seed the real challenge without calling an SMS provider.
  // The browser's confirmation request below continues to the real verification API.
  await page.route('**/api/auth/verification',async route=>{
   if(route.request().method()!=='POST')return route.continue();
   const body=route.request().postDataJSON();
    if(body.channel==='email'&&body.action==='send'){
     interceptedEmailSends++;
     return route.fulfill({
      status:200,
      contentType:'application/json',
      body:JSON.stringify({ok:true,expiresIn:600}),
     });
    }
    if(body.channel==='email'&&body.action==='confirm'){
     interceptedEmailConfirms++;
     return route.fulfill({
      status:503,
      contentType:'application/json',
      body:JSON.stringify({error:'Email verification temporarily unavailable.',code:'EMAIL_PROVIDER_UNAVAILABLE'}),
     });
    }
   if(body.channel!=='phone'||body.action!=='send')return route.continue();
   const destination=normalizePhone(body.phone);
   assert.equal(destination,normalizedPhone);
   const challengeId=`client:${created.id}:phone`;
   const challenge=newChallenge(process.env.JWT_SECRET,challengeId,destination,Date.now());
   phoneVerificationCode=challenge.code;
   await D.collection('account_verifications').insertOne({
    _id:challengeId,
    ...challenge.record,
    state:'ready',
    accountDocumentId:created._id,
    accountEmail:created.email,
    accountRole:'client',
    accountTokenVersion:created.tokenVersion??0,
   });
   return route.fulfill({
    status:200,
    contentType:'application/json',
    body:JSON.stringify({ok:true,expiresIn:600}),
   });
  });
  await emailControls.getByRole('button',{name:'Send verification code'}).click();
  await verificationCard.getByRole('status').filter({hasText:'Code requested.'}).waitFor();
  await verificationCard.locator('#code-email').fill('123456');
  const failedEmailConfirmation=page.waitForResponse(response=>
   response.url().endsWith('/api/auth/verification')&&
   response.request().method()==='POST'&&
   response.request().postDataJSON()?.channel==='email'&&
   response.request().postDataJSON()?.action==='confirm',
  );
  await emailControls.getByRole('button',{name:'Verify email'}).click();
  assert.equal((await failedEmailConfirmation).status(),503);
  await verificationCard.getByRole('alert').filter({hasText:'Email verification temporarily unavailable.'}).waitFor();
  await verificationCard.getByText('Email address — Not verified',{exact:true}).waitFor();
  assert.equal(await verificationCard.locator('#code-email').inputValue(),'123456');
  assert.equal(await verificationCard.getByRole('status').count(),0);
  assert.equal(interceptedEmailSends,1);
  assert.equal(interceptedEmailConfirms,1);
  const unverifiedEmailUser=await D.collection('users').findOne({_id:created._id});
  assert.equal(unverifiedEmailUser?.verifiedEmail,false);
  assert.equal(unverifiedEmailUser?.email,created.email);
  assert.deepEqual(Object.fromEntries(emailFields
   .filter(field=>Object.hasOwn(unverifiedEmailUser,field))
   .map(field=>[field,unverifiedEmailUser[field]])),originalEmailFields);
  assert.equal(await D.collection('account_verifications').countDocuments({accountEmail:created.email}),0);
  checks.push('failed email confirmation shows the API error, keeps the isolated account unverified, and never calls email delivery');

  await verificationCard.locator('#verify-phone').fill('+1 (404) 555-0199');
  await verificationCard.locator('#verify-phone').locator('xpath=..')
   .getByRole('button',{name:'Send verification code'}).click();
  await verificationCard.getByRole('status').filter({hasText:'Code requested.'}).waitFor();
  assert.equal(await verificationCard.locator('#code-phone').count(),1);
  assert.match(phoneVerificationCode,/^\d{6}$/);
  await verificationCard.locator('#code-phone').fill(phoneVerificationCode);
  const confirmation=page.waitForResponse(response=>
   response.url().endsWith('/api/auth/verification')&&
   response.request().method()==='POST'&&
   response.request().postDataJSON()?.action==='confirm',
  );
  await verificationCard.getByRole('button',{name:'Verify phone'}).click();
  const confirmationResponse=await confirmation;
  assert.equal(confirmationResponse.status(),200);
  await verificationCard.getByRole('status').filter({hasText:'Phone verified.'}).waitFor();
  await verificationCard.getByText('Phone number — Verified',{exact:true}).waitFor();
  assert.equal(await verificationCard.locator('#verify-phone').inputValue(),normalizedPhone);

  const verifiedUser=await D.collection('users').findOne({id:created.id});
  const verifiedProfile=await D.collection('client_profiles').findOne({userId:created.id});
  assert.equal(verifiedUser?.phone,normalizedPhone);
  assert.equal(verifiedUser?.verifiedPhone,true);
  assert.equal(verifiedUser?.verifiedPhoneDestination,normalizedPhone);
  assert.equal(verifiedProfile?.phone,normalizedPhone);

  await page.unroute('**/api/auth/verification');
  await page.reload();
  await page.waitForURL(url=>new URL(url).pathname==='/client/dashboard',{timeout:30000});
  const reloadedVerification=page.getByTestId('account-verification');
  await reloadedVerification.getByText('Email address — Not verified',{exact:true}).waitFor();
  await reloadedVerification.getByText('Phone number — Verified',{exact:true}).waitFor();
  assert.equal(await reloadedVerification.locator('#verify-phone').inputValue(),normalizedPhone);
  const reloadedUser=await D.collection('users').findOne({id:created.id});
  const reloadedProfile=await D.collection('client_profiles').findOne({userId:created.id});
  assert.equal(reloadedUser?.phone,normalizedPhone);
  assert.equal(reloadedUser?.verifiedPhone,true);
  assert.equal(reloadedUser?.verifiedEmail,false);
  assert.equal(reloadedProfile?.phone,normalizedPhone);
  checks.push('client who skipped phone can add, verify, and retain the number in the account and profile after reload without live SMS');

 await clearSession();
 await page.goto(base+'/signup');
 await page.locator('[data-testid="policy-checks"] input[type="checkbox"]').nth(2).waitFor();
 await page.locator('[data-testid="auth-name-input"]').fill('Browser Test Phone Client');
 await page.locator('#auth-email').fill(phoneSignupEmail);
 await page.locator('#auth-password').fill('staging-password');
 await page.locator('#auth-phone').fill(signupPhone);
 await acceptPolicies();
 const phoneSignupResponsePromise=page.waitForResponse(response=>
  response.url().endsWith('/api/auth/signup')&&response.request().method()==='POST',
 );
 await page.getByTestId('auth-submit-btn').click();
 const phoneSignupResponse=await phoneSignupResponsePromise;
 assert.equal(phoneSignupResponse.status(),200);
 const phoneSignupResult=await phoneSignupResponse.json();
 await page.waitForURL(url=>new URL(url).pathname==='/client/dashboard',{timeout:30000});
 assert.equal(phoneSignupResult.profile.phone,signupPhone);
 const phoneCreated=await mongo.db(dbName).collection('users').findOne({email:phoneSignupEmail});
 assert.ok(phoneCreated);
 assert.equal(phoneCreated.role,'client');
 const phoneClientProfile=await mongo.db(dbName).collection('client_profiles').findOne({userId:phoneCreated.id});
 assert.ok(phoneClientProfile);
 assert.equal(phoneClientProfile.phone,signupPhone);
 const phoneVerificationCard=page.getByTestId('account-verification');
 await phoneVerificationCard.getByText('Phone number — Not verified',{exact:true}).waitFor();
 assert.equal(await phoneVerificationCard.locator('#verify-phone').inputValue(),signupPhone);
 let verificationPostCount=0;
 await page.route('**/api/auth/verification',async route=>{
  if(route.request().method()!=='POST')return route.continue();
  const body=route.request().postDataJSON();
  assert.equal(body.channel,'phone');
  verificationPostCount++;
  if(body.action==='send'){
   return route.fulfill({
    status:200,
    contentType:'application/json',
    body:JSON.stringify({ok:true,expiresIn:600}),
   });
  }
  assert.equal(body.action,'confirm');
  return route.fulfill({
   status:500,
   contentType:'application/json',
   body:JSON.stringify({ok:false,error:'Phone verification could not be saved.'}),
  });
 });
 const phoneControls=phoneVerificationCard.locator('#verify-phone').locator('xpath=..');
 await phoneVerificationCard.locator('#verify-phone').fill('+1 (404) 555-0100');
 await phoneControls.getByRole('button',{name:'Send verification code'}).click();
 await phoneVerificationCard.getByRole('status').filter({hasText:'Code requested.'}).waitFor();
 await phoneVerificationCard.locator('#code-phone').fill('123456');
 await phoneControls.getByRole('button',{name:'Verify phone'}).click();
 await phoneVerificationCard.getByRole('alert')
  .filter({hasText:'Phone verification could not be saved.'}).waitFor();
 assert.equal(await phoneVerificationCard.locator('#verify-phone').inputValue(),signupPhone);
 await phoneVerificationCard.getByText('Phone number — Not verified',{exact:true}).waitFor();
 assert.equal(await phoneVerificationCard.locator('#code-phone').count(),0);
 assert.equal(verificationPostCount,2);
 const failedSaveUser=await mongo.db(dbName).collection('users').findOne({id:phoneCreated.id});
 const failedSaveProfile=await mongo.db(dbName).collection('client_profiles').findOne({userId:phoneCreated.id});
 assert.equal(failedSaveUser?.phone,signupPhone);
 assert.equal(failedSaveUser?.verifiedPhone,false);
 assert.equal(failedSaveProfile?.phone,signupPhone);
 await page.unroute('**/api/auth/verification');
 checks.push('failed phone verification shows the API error, restores the saved number, stays unverified, and does not change isolated account data or call SMS');
 checks.push('client signup stores the submitted phone number on the created client profile');

  await clearSession();
  const proUser=await D.collection('users').findOne({id:fixture.accounts.pro.id,role:'pro'});
  const proProfile=await D.collection('pro_profiles').findOne({userId:fixture.accounts.pro.id});
  assert.ok(proUser);
  assert.ok(proProfile);
  assert.ok(proProfile.businessPhone);
  assert.ok(proProfile.businessEmail);
  const businessContacts={businessPhone:proProfile.businessPhone,businessEmail:proProfile.businessEmail};
  const phoneFields=['phone','verifiedPhone','verifiedPhoneAt','verifiedPhoneDestination'];
  const professionalEmailFields=['verifiedEmail','verifiedEmailAt','verifiedEmailDestination'];
  const profileEmailFields=['email',...professionalEmailFields];
  const snapshotPhoneFields=document=>Object.fromEntries(phoneFields
   .filter(field=>Object.hasOwn(document,field))
   .map(field=>[field,document[field]]));
  const snapshotFields=(document,fields)=>Object.fromEntries(fields
   .filter(field=>Object.hasOwn(document,field))
   .map(field=>[field,document[field]]));
  const originalUserPhoneFields=snapshotPhoneFields(proUser);
  const originalProfilePhoneFields=snapshotPhoneFields(proProfile);
  const originalUserEmailFields=snapshotFields(proUser,professionalEmailFields);
  const originalProfileEmailFields=snapshotFields(proProfile,profileEmailFields);
  const emailChallengeId=`pro:${proUser.id}:email`;
  const proChallengeId=`pro:${proUser.id}:phone`;
  const personalPhone='+14045550177';
  let emailCode,phoneCode,interceptedProfessionalEmailSends=0,interceptedSmsSends=0,verificationRouteInstalled=false;
  try{
   await D.collection('users').updateOne({_id:proUser._id},{$set:{verifiedEmail:false},$unset:{verifiedEmailAt:'',verifiedEmailDestination:''}});
   await D.collection('pro_profiles').updateOne({_id:proProfile._id},{$set:{verifiedEmail:false},$unset:{verifiedEmailAt:'',verifiedEmailDestination:''}});
   await page.goto(base+'/pro/login');
   await page.locator('#auth-email').fill(fixture.accounts.pro.email);
   await page.locator('#auth-password').fill(fixture.accounts.pro.password);
   await page.getByTestId('auth-submit-btn').click();
   await page.waitForURL(url=>new URL(url).pathname==='/pro/dashboard',{timeout:30000});
   await page.goto(base+'/pro/dashboard?tab=profile');

   const verificationCard=page.getByTestId('account-verification');
   await verificationCard.getByText('Sign-in email — Not verified',{exact:true}).waitFor();
   await verificationCard.getByText('Phone number — Not verified',{exact:true}).waitFor();
   await verificationCard.getByText(/personal phone number/).waitFor();
   await verificationCard.getByText(/Separate business contact details are not verified by this process/).waitFor();
   assert.equal(await verificationCard.locator('#verify-phone').inputValue(),proUser.phone);

   await page.route('**/api/auth/verification',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    const body=route.request().postDataJSON();
    if(body.action==='send'){
     if(body.channel==='email'){
      const challenge=newChallenge(process.env.JWT_SECRET,emailChallengeId,proUser.email,Date.now());
      emailCode=challenge.code;
      await D.collection('account_verifications').deleteOne({_id:emailChallengeId});
      await D.collection('account_verifications').insertOne({
       _id:emailChallengeId,
       ...challenge.record,
       state:'ready',
       accountDocumentId:proUser._id,
       accountEmail:proUser.email,
       accountRole:'pro',
       accountTokenVersion:proUser.tokenVersion??0,
      });
      interceptedProfessionalEmailSends++;
      return route.fulfill({
       status:200,
       contentType:'application/json',
       body:JSON.stringify({ok:true,expiresIn:600}),
      });
     }
     assert.equal(body.channel,'phone');
     const destination=normalizePhone(body.phone);
     assert.equal(destination,personalPhone);
     const challenge=newChallenge(process.env.JWT_SECRET,proChallengeId,destination,Date.now());
     phoneCode=challenge.code;
     await D.collection('account_verifications').deleteOne({_id:proChallengeId});
     await D.collection('account_verifications').insertOne({
      _id:proChallengeId,
      ...challenge.record,
      state:'ready',
      accountDocumentId:proUser._id,
      accountEmail:proUser.email,
      accountRole:'pro',
      accountTokenVersion:proUser.tokenVersion??0,
     });
     interceptedSmsSends++;
     return route.fulfill({
      status:200,
      contentType:'application/json',
      body:JSON.stringify({ok:true,expiresIn:600}),
     });
    }
     if(body.action==='confirm'&&['email','phone'].includes(body.channel))return route.continue();
    return route.abort();
   });
   verificationRouteInstalled=true;
    const emailControls=verificationCard.locator('#verify-email').locator('xpath=..');
    await emailControls.getByRole('button',{name:'Send verification code'}).click();
    await verificationCard.getByRole('status').filter({hasText:'Code requested.'}).waitFor();
    assert.match(emailCode,/^\d{6}$/);
    await verificationCard.locator('#code-email').fill(emailCode);
    const emailConfirmation=page.waitForResponse(response=>
     response.url().endsWith('/api/auth/verification')&&
     response.request().method()==='POST'&&
     response.request().postDataJSON()?.channel==='email'&&
     response.request().postDataJSON()?.action==='confirm',
    );
    await emailControls.getByRole('button',{name:'Verify email'}).click();
    assert.equal((await emailConfirmation).status(),200);
    await verificationCard.getByRole('status').filter({hasText:'Professional account email verified.'}).waitFor();
    await verificationCard.getByText('Sign-in email — Verified',{exact:true}).waitFor();
    assert.equal(interceptedProfessionalEmailSends,1);

    const verifiedEmailUser=await D.collection('users').findOne({_id:proUser._id});
    const verifiedEmailProfile=await D.collection('pro_profiles').findOne({_id:proProfile._id});
    assert.equal(verifiedEmailUser?.email,proUser.email);
    assert.equal(verifiedEmailUser?.verifiedEmail,true);
    assert.equal(verifiedEmailUser?.verifiedEmailDestination,proUser.email);
    assert.equal(verifiedEmailProfile?.email,proUser.email);
    assert.equal(verifiedEmailProfile?.businessEmail,businessContacts.businessEmail);
    assert.equal(verifiedEmailProfile?.verifiedEmail,true);

   await verificationCard.locator('#verify-phone').fill('+1 (404) 555-0177');
   const phoneControls=verificationCard.locator('#verify-phone').locator('xpath=..');
   await phoneControls.getByRole('button',{name:'Send verification code'}).click();
   await verificationCard.getByRole('status').filter({hasText:'Code requested.'}).waitFor();
   assert.match(phoneCode,/^\d{6}$/);
   await verificationCard.locator('#code-phone').fill(phoneCode);
   const confirmation=page.waitForResponse(response=>
    response.url().endsWith('/api/auth/verification')&&
    response.request().method()==='POST'&&
    response.request().postDataJSON()?.action==='confirm',
   );
   await phoneControls.getByRole('button',{name:'Verify phone'}).click();
   assert.equal((await confirmation).status(),200);
   await verificationCard.getByRole('status').filter({hasText:'Phone verified.'}).waitFor();
   await verificationCard.getByText('Phone number — Verified',{exact:true}).waitFor();
   assert.equal(interceptedSmsSends,1);

   const verifiedUser=await D.collection('users').findOne({_id:proUser._id});
   const verifiedProfile=await D.collection('pro_profiles').findOne({_id:proProfile._id});
   assert.equal(verifiedUser?.phone,personalPhone);
    assert.equal(verifiedUser?.verifiedPhone,true);
    assert.equal(verifiedUser?.verifiedPhoneDestination,personalPhone);
   assert.equal(verifiedProfile?.phone,personalPhone);
    assert.equal(verifiedProfile?.verifiedPhone,true);
    assert.equal(verifiedProfile?.verifiedPhoneDestination,personalPhone);
   assert.equal(verifiedProfile?.businessPhone,businessContacts.businessPhone);
   assert.equal(verifiedProfile?.businessEmail,businessContacts.businessEmail);
    const ownerProfileResponse=await page.evaluate(async id=>{
     const response=await fetch(`/api/pros/${encodeURIComponent(id)}`);
     return {status:response.status,body:await response.json()};
    },proProfile.id);
    assert.equal(ownerProfileResponse.status,200);
    assert.equal(ownerProfileResponse.body.phone,personalPhone);
    assert.equal(ownerProfileResponse.body.verifiedPhone,true);
    assert.equal(ownerProfileResponse.body.verifiedPhoneDestination,personalPhone);
    const anonymousContext=await browser.newContext();
    try{
     const publicResponse=await anonymousContext.request.get(`${base}/api/pros/${encodeURIComponent(proProfile.id)}`);
     assert.equal(publicResponse.status(),200);
     const publicBody=await publicResponse.json();
     assert.equal(Object.hasOwn(publicBody,'phone'),false);
     assert.equal(Object.hasOwn(publicBody,'verifiedPhoneAt'),false);
     assert.equal(Object.hasOwn(publicBody,'verifiedPhoneDestination'),false);
     assert.equal(JSON.stringify(publicBody).includes(personalPhone),false);
    }finally{
     await anonymousContext.close();
    }
   checks.push('professional verifies the sign-in email with mocked delivery while keeping the business email unchanged');
   checks.push('professional verifies a personal phone, sees its status, and keeps separate business phone and email contacts unchanged without SMS delivery');
    checks.push('anonymous professional profile response omits the personal phone and verification destination while the owner can still view phone status');
  }finally{
   if(verificationRouteInstalled)await page.unroute('**/api/auth/verification');
   await D.collection('account_verifications').deleteOne({_id:emailChallengeId});
   await D.collection('account_verifications').deleteOne({_id:proChallengeId});
   const restoreFields=(fields,original)=>({
    ...(Object.keys(original).length?{$set:original}:{}),
    ...(fields.some(field=>!Object.hasOwn(original,field))
     ?{$unset:Object.fromEntries(fields.filter(field=>!Object.hasOwn(original,field)).map(field=>[field,'']))}
     :{}),
   });
   await D.collection('users').updateOne({_id:proUser._id},restoreFields([...phoneFields,...professionalEmailFields],{...originalUserPhoneFields,...originalUserEmailFields}));
   await D.collection('pro_profiles').updateOne({_id:proProfile._id},restoreFields([...phoneFields,...profileEmailFields],{...originalProfilePhoneFields,...originalProfileEmailFields}));
   await clearSession();
  }

 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({checks,errors},null,2));
}finally{
 try{
  const D=mongo.db(dbName);
  await D.collection('account_verifications').deleteMany({accountEmail:signupEmail});
  for(const email of [signupEmail,phoneSignupEmail]){
   const created=await D.collection('users').findOne({email});
   if(created){
    await D.collection('client_profiles').deleteMany({userId:created.id});
    await D.collection('users').deleteOne({_id:created._id});
   }
  }
 }finally{
  await browser.close();
  await mongo.close();
 }
}
