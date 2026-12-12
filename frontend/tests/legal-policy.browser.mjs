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
const assertUngated=async()=>{
  assert.equal(await page.getByTestId('policy-gate').count(),0);
  assert.equal(await page.getByRole('heading',{name:'Review and accept our policies',exact:true}).count(),0);
  assert.equal(await page.evaluate(async()=> (await fetch('/api/auth/me',{cache:'no-store'})).status),200);
};
const acceptanceFields=['acceptedTos','acceptedPrivacy','acceptedGuidelines','policyAcceptanceHistory'];
const readEvidence=async(D,id)=>{
  const row=await D.collection('users').findOne({id});
  return Object.fromEntries(acceptanceFields.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));
};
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
  // Only this disposable fixture is modified. Keep prior history to prove
  // ordinary navigation never invents, deletes or replaces consent records.
  await D.collection('users').updateOne({id:fixture.accounts.client.id},{$unset:{acceptedTos:'',acceptedPrivacy:'',acceptedGuidelines:''}});
  const clientEvidence=await readEvidence(D,fixture.accounts.client.id);
  let statusPolls=0;
  await page.route('**/api/legal?status=1',route=>{statusPolls++;return route.fulfill({status:503,contentType:'application/json',body:'{}'});});
  await login(fixture.accounts.client);
  await assertUngated();
  await page.reload();await assertUngated();
  assert.equal(statusPolls,0);
  assert.deepEqual(await readEvidence(D,fixture.accounts.client.id),clientEvidence);
  checks.push('existing client without current consent signs in and reloads without a gate, policy poll or acceptance writes');
  for(const path of ['/terms','/privacy','/guidelines','/forgot-password']){
    await page.goto(base+path);
    assert.equal(await page.getByTestId('policy-gate').count(),0);
  }
  checks.push('public legal and recovery pages remain accessible');
  await page.context().clearCookies();
  for(const path of ['/terms','/privacy','/guidelines']){
    await page.goto(base+path);
    for(const [name,href,testId] of [
      ['Return to client signup','/signup','auth-form-client-signup'],
      ['Return to professional signup','/pro/signup','auth-form-pro-signup'],
    ]){
      const link=page.getByRole('link',{name,exact:true});
      await link.waitFor();
      assert.equal(await link.getAttribute('href'),href);
      assert.ok(await link.evaluate(element=>element.tagName==='A'&&element.tabIndex>=0),
        `${name} must be keyboard focusable`);
      await page.evaluate(()=>document.activeElement?.blur());
      let reachedByKeyboard=false;
      for(let tab=0;tab<40&&!reachedByKeyboard;tab++){
        await page.keyboard.press('Tab');
        reachedByKeyboard=await link.evaluate(element=>document.activeElement===element);
      }
      assert.equal(reachedByKeyboard,true,`${name} must be reachable by keyboard`);
      await link.click();
      await page.getByTestId(testId).waitFor({timeout:30000});
      assert.equal(new URL(page.url()).pathname,href);
      await page.goBack();
      await page.getByRole('link',{name,exact:true}).waitFor();
    }
  }
  checks.push('all full policy pages provide keyboard-focusable client and professional signup routes');
  for(const path of ['/signup','/pro/signup']){
    await page.goto(base+path);
    const boxes=page.locator('[data-testid="policy-checks"] input[type="checkbox"]');
    await boxes.nth(2).waitFor();
    assert.equal(await boxes.count(),3);
    for(let i=0;i<3;i++)assert.equal(await boxes.nth(i).isChecked(),false);
    assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
    assert.equal(await page.getByRole('link',{name:'Read full policy (opens in a new tab)',exact:true}).count(),3);
    await boxes.nth(0).check();await boxes.nth(1).check();
    assert.equal(await page.getByTestId('auth-submit-btn').isDisabled(),true);
    await boxes.nth(2).check();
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
  const adminEvidence=await readEvidence(D,fixture.accounts.admin.id);
  await assertUngated();
  await page.reload();await assertUngated();
  assert.equal(statusPolls,0);
  assert.ok((await page.context().cookies()).some(c=>c.name==='pl_access_token'));
  checks.push('administrator can use dashboard without global policy status service');
  await page.getByTestId('admin-tab-cms').click();
  await page.getByTestId('cms-content-textarea').waitFor();
  await page.getByTestId('cms-content-textarea').fill((await page.getByTestId('cms-content-textarea').inputValue())+'\\n\\nIsolated browser publication.');
  page.once('dialog',dialog=>dialog.accept());
  const published=page.waitForResponse(r=>r.url().endsWith('/api/cms')&&r.request().method()==='PUT');
  await page.getByTestId('cms-save-btn').click();
  assert.equal((await published).status(),200);
  await page.getByText('Page saved',{exact:true}).waitFor({timeout:30000});
  await assertUngated();
  assert.deepEqual(await readEvidence(D,fixture.accounts.admin.id),adminEvidence);
  assert.equal(statusPolls,0);
  checks.push('administrator publishes a revision without renewed consent or changes to historical acceptance');
  await D.collection('payment_transactions').insertOne({id:'browser-payment-review',proId:'browser-pro-review',paymentStatus:'paid',credits:9,createdAt:new Date()});
  await D.collection('credits_transactions').insertMany([{id:'browser-refund-review',proId:'browser-pro-review',type:'refund',amount:3,createdAt:new Date()},{id:'browser-referral-review',proId:'browser-pro-review',type:'referral_bonus',amount:4,createdAt:new Date()}]);
  await D.collection('payment_transactions').insertOne({id:'browser-missing-ledger',sessionId:'browser-missing-session',fulfillmentVersion:1,fulfillmentState:'completed',proId:'browser-pro-review',credits:8});
  await D.collection('lead_purchase_claims').insertOne({_id:'browser-lead-review',state:'pending',leadId:'browser-review-lead',proId:'browser-pro-review',cost:7,bonus:0,mode:'manual',createdAt:new Date(),nextAttemptAt:new Date(Date.now()+3600000),lastError:'reconciliation_required'});
  await D.collection('refund_decisions').insertOne({id:'browser-blocked-refund',leadId:'browser-review-lead',proId:'browser-pro-review',status:'fulfillment_pending',decision:'auto_full',refundCredits:15,recoveryError:'reconciliation_required',recoveryNextAt:new Date(Date.now()+3600000),createdAt:new Date()});
  await D.collection('admin_credit_adjustments').insertOne({operationId:'browser-rejected-adjustment',proId:'browser-pro-review',state:'rejected',amount:-15,rejectionReason:'insufficient_or_invalid_balance',completedAt:new Date()});
  await D.collection('payment_reversal_events').insertMany([{eventId:'browser-checked-reversal',objectId:'browser-checked-refund',proId:'browser-pro-review',state:'review_required',kind:'refund',providerStatus:'succeeded',currency:'usd',amountCents:300,liveMode:false,settlementPolicyVersion:1,settlementCheckedAt:new Date(),createdAt:new Date()},{eventId:'browser-pending-reversal',objectId:'browser-pending-refund',proId:'browser-pro-review',state:'review_required',kind:'refund',providerStatus:'pending',currency:'usd',amountCents:500,liveMode:false,settlementPolicyVersion:1,settlementError:'payment_not_ready',settlementNextAt:new Date(Date.now()+3600000),createdAt:new Date()}]);
  await page.getByRole('tab',{name:'Referral Reconciliation',exact:true}).click();
  await page.getByRole('heading',{name:'Historical review candidates'}).waitFor({timeout:30000});
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await page.getByRole('heading',{name:'Historical review candidates'}).waitFor({timeout:30000});
  for(const name of ['Payment reconciliation','Refund reconciliation','Administrator adjustment exceptions','Stripe reversal review','Reversal liability and overlap exceptions','Coupon reservation exceptions'])await page.getByRole('heading',{name,exact:true}).waitFor({timeout:30000});
  for(const id of ['browser-payment-review','browser-refund-review','browser-referral-review'])await page.getByText(id,{exact:true}).waitFor({timeout:30000});
  await page.getByText(/missing_ledger.*payment_transactions/).first().waitFor({timeout:30000});
  await page.getByRole('heading',{name:'Lead purchase reconciliation',exact:true}).waitFor({timeout:30000});
  await page.getByText(/browser-review-lead.*7 credits.*reconciliation_required/).waitFor({timeout:30000});
  await page.getByText(/browser-blocked-refund.*15 credits.*reconciliation_required/).waitFor({timeout:30000});
  await page.getByText(/browser-rejected-adjustment.*Terminal rejected.*insufficient_or_invalid_balance/).waitFor({timeout:30000});
  await page.getByText(/browser-checked-refund.*succeeded.*Checked/).waitFor({timeout:30000});
  await page.getByText(/browser-pending-refund.*pending.*payment_not_ready/).waitFor({timeout:30000});
  checks.push('blocked net refund, terminal administrator rejection and reversal check states displayed');
  for (const kind of ['payment','referral','refund','leadDebit','leadAccess']) {
    const exportLink = page.getByRole('link',{name:`Export ${kind} review page (JSON) (opens in a new tab)`,exact:true});
    await exportLink.waitFor({timeout:30000});
    assert.equal(await exportLink.getAttribute('target'),'_blank');
    assert.match(await exportLink.getAttribute('rel'),/\bnoreferrer\b/);
  }
  await page.getByRole('button',{name:'Record review snapshot',exact:true}).click();
  await page.getByText('Review snapshot recorded',{exact:true}).waitFor({timeout:30000});
  assert.ok(await D.collection('financial_review_runs').countDocuments({actorId:fixture.accounts.admin.id})>0);
  await page.route('**/api/admin/referral-reconciliation',r=>r.fulfill({status:503,contentType:'application/json',body:'{}'}));
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'Reconciliation report unavailable'}).waitFor();
  await page.unroute('**/api/admin/referral-reconciliation');
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await page.getByText('browser-payment-review',{exact:true}).waitFor();
  checks.push('populated financial review, persistent snapshot, unavailable service and refresh recovery');
  await page.getByRole('tab',{name:'Users',exact:true}).click();
  const userRow=page.getByTestId(`user-row-${fixture.accounts.admin.id}`);
  await userRow.locator('[role="button"]').first().click();
  await page.getByText('Terms of Service').first().waitFor({timeout:15000});
  await save('policy-admin-acceptance-status');
  checks.push('administrator user listing displays individual acceptance status');
  await page.context().clearCookies();
  await login(fixture.accounts.client);
  await assertUngated();
  assert.deepEqual(await readEvidence(D,fixture.accounts.client.id),clientEvidence);
  assert.equal(statusPolls,0);
  assert.equal(await page.evaluate(async()=> (await fetch('/api/auth/logout',{method:'POST'})).status),200);
  assert.equal(await page.evaluate(async()=> (await fetch('/api/auth/me',{cache:'no-store'})).status),401);
  assert.equal((await page.context().cookies()).some(c=>c.name==='pl_access_token'&&c.value),false);
  checks.push('existing client stays ungated after publication; normal sign-out revokes browser session without recording consent');
  assert.deepEqual(errors,[]);
  await writeFile('../generated-artifacts/policy-browser-results.json',JSON.stringify({checks,errors},null,2));
  console.log(JSON.stringify({checks,errors},null,2));
}finally{
  await browser.close();
  await mongo.close();
}
