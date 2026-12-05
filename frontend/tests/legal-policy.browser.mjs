import {isolatedTarget} from './isolated-target.mjs';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
import {MongoClient} from 'mongodb';

const fixture=JSON.parse(await readFile(process.env.STAGING_BROWSER_FIXTURE,'utf8'));
assert.match(fixture.dbName,/^policy_staging_/);
const {base,uri,dbName}=isolatedTarget();
assert.equal(fixture.dbName,dbName);
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||chromium.executablePath();
const mongo=new MongoClient(uri);
const browser=await chromium.launch({executablePath,args:['--no-sandbox']});
const checks=[],errors=[];
const page=await browser.newPage({viewport:{width:1440,height:1000}});
page.on('pageerror',e=>errors.push(e.message));
const save=async name=>page.screenshot({path:`../generated-artifacts/${name}.jpg`,fullPage:true});
async function acceptInBrowser(){
  await page.locator('[data-testid="policy-gate"]').waitFor();
  const boxes=page.locator('[data-testid="policy-gate"] input[type="checkbox"]');
  await boxes.nth(2).waitFor({timeout:30000});
  assert.equal(await boxes.count(),3);
  for(let i=0;i<3;i++)assert.equal(await boxes.nth(i).isChecked(),false);
  const button=page.getByRole('button',{name:'Accept and continue',exact:true});
  assert.equal(await button.isDisabled(),true);
  await boxes.nth(0).check();await boxes.nth(1).check();
  assert.equal(await button.isDisabled(),true);
  await boxes.nth(2).check();
  assert.equal(await button.isEnabled(),true);
  assert.equal(await page.getByRole('link',{name:'Read full policy'}).count(),3);
  await save('policy-review-before-acceptance');
  await button.click();
  await page.locator('[data-testid="policy-gate"]').waitFor({state:'detached',timeout:30000});
}
async function login(account,path='/login'){
  await page.goto(base+path);
  await page.locator('#auth-email').fill(account.email);
  await page.locator('#auth-password').fill(account.password);
  await page.getByTestId('auth-submit-btn').click();
  await page.waitForURL(/dashboard/,{timeout:30000});
}
try{
  await mongo.connect();
  const D=mongo.db(dbName);
  await D.collection('users').updateOne({id:fixture.accounts.client.id},{$unset:{acceptedTos:'',acceptedPrivacy:'',acceptedGuidelines:''}});
  await login(fixture.accounts.client);
  await acceptInBrowser();
  checks.push('existing client requires three unchecked confirmations before proceeding');
  await page.reload();
  await page.getByTestId('policy-gate').waitFor({state:'detached',timeout:30000});
  assert.equal(await page.getByTestId('policy-gate').count(),0);
  checks.push('acceptance survives reload');
  for(const path of ['/terms','/forgot-password']){
    await page.goto(base+path);
    assert.equal(await page.getByTestId('policy-gate').count(),0);
  }
  checks.push('public legal and recovery pages remain accessible');
  await page.context().clearCookies();
  for(const path of ['/signup','/pro/signup']){
    await page.goto(base+path);
    const boxes=page.locator('[data-testid="policy-checks"] input[type="checkbox"]');
    await boxes.nth(2).waitFor();
    assert.equal(await boxes.count(),3);
    for(let i=0;i<3;i++)assert.equal(await boxes.nth(i).isChecked(),false);
    assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
    await boxes.nth(0).check();await boxes.nth(1).check();await boxes.nth(2).check();
    assert.equal(await page.getByTestId('auth-submit-btn').isEnabled(),true);
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(base+'/signup');
  await page.locator('[data-testid="policy-checks"] input').nth(2).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await save('policy-signup-mobile');
  await page.setViewportSize({width:1440,height:1000});
  checks.push('both signup forms have three independent unchecked confirmations; mobile layout fits');
  await login(fixture.accounts.admin,'/admin/login');
  await page.route('**/api/legal?status=1',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Isolated outage fixture'})}));
  await page.reload();
  await page.getByRole('alert').filter({hasText:'Could not verify policy status'}).waitFor();
  assert.ok((await page.context().cookies()).some(c=>c.name==='pl_access_token'));
  await page.goto(base+'/forgot-password');
  assert.equal(await page.getByTestId('policy-gate').count(),0);
  await page.goto(base+'/admin/dashboard');
  await page.getByRole('button',{name:'Retry',exact:true}).waitFor();
  await page.unroute('**/api/legal?status=1');
  await page.getByRole('button',{name:'Retry',exact:true}).click();
  await page.getByTestId('policy-gate').waitFor({state:'detached'});
  checks.push('temporary policy-service failures are retryable without destroying the session or blocking recovery');
  await page.getByTestId('admin-tab-cms').click();
  await page.getByTestId('cms-content-textarea').waitFor();
  await page.getByTestId('cms-content-textarea').fill((await page.getByTestId('cms-content-textarea').inputValue())+'\n\nIsolated browser publication.');
  page.once('dialog',dialog=>dialog.accept());
  await page.getByTestId('cms-save-btn').click();
  await acceptInBrowser();
  checks.push('administrator can publish a revision and must reaccept afterward');
  await page.getByRole('tab',{name:'Referral Reconciliation',exact:true}).click();
  await page.getByRole('heading',{name:'Historical review candidates'}).waitFor({timeout:30000});
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await page.getByRole('heading',{name:'Historical review candidates'}).waitFor({timeout:30000});
  for(const name of ['Payment reconciliation','Refund reconciliation','Administrator adjustment exceptions','Stripe reversal review','Reversal liability and overlap exceptions','Coupon reservation exceptions'])await page.getByRole('heading',{name,exact:true}).waitFor({timeout:30000});
  checks.push('administrator reconciliation report loads and refreshes all financial sections');
  await page.getByRole('tab',{name:'Users',exact:true}).click();
  const userRow=page.getByTestId(`user-row-${fixture.accounts.admin.id}`);
  await userRow.locator('[role="button"]').first().click();
  await page.getByText('Terms of Service').first().waitFor({timeout:15000});
  await save('policy-admin-acceptance-status');
  checks.push('administrator user listing displays individual acceptance status');
  await page.context().clearCookies();
  await login(fixture.accounts.client);
  await page.locator('[data-testid="policy-gate"] input').nth(2).waitFor();
  await page.getByRole('button',{name:'Decline / Sign out'}).click();
  await page.waitForURL(base+'/');
  assert.equal((await page.context().cookies()).some(c=>c.name==='pl_access_token'&&c.value),false);
  checks.push('declining current policies signs out without recording acceptance');
  assert.deepEqual(errors,[]);
  await writeFile('../generated-artifacts/policy-browser-results.json',JSON.stringify({checks,errors},null,2));
  console.log(JSON.stringify({checks,errors},null,2));
}finally{
  await browser.close();
  await mongo.close();
}
