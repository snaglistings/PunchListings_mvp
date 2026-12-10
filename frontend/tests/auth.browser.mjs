import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {MongoClient} from 'mongodb';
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
page.on('pageerror',error=>errors.push(error.message));

async function clearSession(){
 await context.clearCookies();
 await page.evaluate(()=>localStorage.clear());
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
 for(let i=0;i<3;i++){
  await checkboxes.nth(i).check();
  assert.equal(await checkboxes.nth(i).isChecked(),true);
  assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),i<2);
 }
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
 await page.getByRole('alert').filter({hasText:'Policies unavailable. Retry before signing up.'}).waitFor();
 assert.equal(await page.getByTestId('policy-retry-btn').isVisible(),true);
 assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
 await page.locator('[data-testid="auth-name-input"]').fill('Browser Test Client');
 await page.locator('#auth-email').fill(signupEmail);
 await page.locator('#auth-password').fill('staging-password');
 await page.locator('#auth-phone').fill('+14045550123');
 allowPolicyRecovery=true;
 await page.getByTestId('policy-retry-btn').click();
 await page.locator('[data-testid="policy-checks"] input[type="checkbox"]').nth(2).waitFor();
 assert.ok(policyRequests>=2);
 assert.equal(await page.getByRole('alert').count(),0);
 assert.equal(await page.locator('[data-testid="auth-name-input"]').inputValue(),'Browser Test Client');
 assert.equal(await page.locator('#auth-email').inputValue(),signupEmail);
 assert.equal(await page.locator('#auth-password').inputValue(),'staging-password');
 assert.equal(await page.locator('#auth-phone').inputValue(),'+14045550123');
 await page.unroute('**/api/legal*');
 checks.push('signup policy outage shows a retry path; recovery keeps entered details and loads current policies');
 await acceptPolicies();
 const submitted=page.waitForResponse(response=>
  response.url().endsWith('/api/auth/signup')&&response.request().method()==='POST',
 );
 await page.getByTestId('auth-submit-btn').click();
 assert.equal((await submitted).status(),200);
 await page.waitForURL(url=>new URL(url).pathname==='/client/dashboard',{timeout:30000});
 const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('pl_user')||'null'));
 assert.equal(stored?.email,signupEmail);
 assert.equal(stored?.role,'client');
 const created=await mongo.db(dbName).collection('users').findOne({email:signupEmail});
 assert.ok(created);
 assert.equal(created.role,'client');
 assert.equal(created.policyAcceptanceHistory?.length,3);
 checks.push('accepted signup creates the account, records the policy versions and redirects to the client dashboard');

 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({checks,errors},null,2));
}finally{
 try{
  const D=mongo.db(dbName);
  const created=await D.collection('users').findOne({email:signupEmail});
  if(created){
   await D.collection('client_profiles').deleteMany({userId:created.id});
   await D.collection('users').deleteOne({_id:created._id});
  }
 }finally{
  await browser.close();
  await mongo.close();
 }
}
