import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {MongoClient} from 'mongodb';
import {isolatedTarget} from './isolated-target.mjs';
const {base,uri,dbName}=isolatedTarget(),fixture=JSON.parse(await readFile(process.env.STAGING_BROWSER_FIXTURE,'utf8'));
assert.equal(fixture.dbName,dbName);
const mongo=new MongoClient(uri),browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||chromium.executablePath(),args:['--no-sandbox']});
const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();
async function login(a,path){
 await page.goto(base+path);await page.locator('#auth-email').fill(a.email);await page.locator('#auth-password').fill(a.password);await page.getByTestId('auth-submit-btn').click();await page.waitForURL(/dashboard/,{timeout:30000});
}
try{
 await mongo.connect();const D=mongo.db(dbName),catalog=await (await fetch(base+'/api/trades')).json(),trade=catalog.find(t=>t.name==='Plumbing & Pipefitting');
 assert.ok(trade?.skills?.length);const skill=trade.skills[0],owner=fixture.accounts.client,pro=fixture.accounts.pro;
 const proProfile=await D.collection('pro_profiles').findOne({userId:pro.id});
 assert.ok(proProfile,'isolated professional profile exists');
 const preparedProfile=await D.collection('pro_profiles').updateOne(
  {userId:pro.id,id:proProfile.id},
  {$set:{taxonomyVersion:1,qualifications:[{tradeId:trade.id,skillIds:[skill.id]}],autoMatch:{enabled:true,radiusMiles:10,maxCreditCost:5,selections:[{tradeId:trade.id,skillIds:[skill.id]}]}}},
 );
 assert.equal(preparedProfile.matchedCount,1,'isolated profile fixture has canonical matching data');
 await D.collection('users').updateOne({id:owner.id,email:owner.email},{$set:{verifiedEmail:true,verifiedEmailAt:new Date(),verifiedEmailDestination:owner.email}});
 await login(fixture.accounts.admin,'/admin/login');
 await page.getByRole('tab',{name:'All Leads'}).click();
 const form=page.getByTestId('admin-create-lead');await form.locator('select').first().locator('option[value="'+trade.id+'"]').waitFor({state:'attached'});await form.locator('select').first().selectOption(trade.id);
 await form.getByRole('checkbox',{name:skill.name,exact:true}).check();
 for(const [label,value] of [['Customer name','Marketplace acceptance fixture'],['Customer email',owner.email],['Customer phone','4045550100'],['Existing customer account ID (optional)',owner.id],['ZIP','30303'],['Final lead credit cost','9'],['Project description','Isolated admin draft acceptance']])await form.getByLabel(label,{exact:true}).fill(value);
 const saved=page.waitForResponse(r=>r.url().endsWith('/api/leads')&&r.request().method()==='POST');
 await form.getByRole('button',{name:'Save lead draft'}).click();const response=await saved;assert.equal(response.status(),201);const draft=(await response.json()).lead;
 assert.equal(draft.status,'draft');assert.equal(draft.creditCost,9);assert.deepEqual(draft.requiredSkillIds,[skill.id]);assert.equal(await D.collection('lead_purchase_claims').countDocuments({leadId:draft.id}),0);
 assert.equal(await page.evaluate(async id=>(await fetch('/api/leads/'+id+'/publish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({consent:true,expectedUpdatedAt:null})})).status,draft.id),403);
 await context.clearCookies();await page.evaluate(()=>localStorage.clear());
 await login(pro,'/pro/login');
 assert.equal(await page.evaluate(async id=>(await (await fetch('/api/leads')).json()).some(l=>l.id===id),draft.id),false);
 assert.equal(await page.evaluate(async id=>(await fetch('/api/leads/'+id+'/publish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({consent:true,expectedUpdatedAt:null})})).status,draft.id),403);
 await page.goto(base+'/pro/dashboard?tab=profile');await page.getByTestId('automatch-card').waitFor({timeout:30000});
 const card=page.getByTestId('automatch-card'),toggle=card.getByTestId('automatch-toggle');await toggle.uncheck();
 const save=page.waitForResponse(r=>r.url().includes('/api/pros/')&&r.request().method()==='PUT');await card.getByTestId('automatch-save').click();assert.equal((await save).status(),200);
 assert.equal((await D.collection('pro_profiles').findOne({userId:pro.id})).autoMatch.enabled,false);
 await context.clearCookies();await page.evaluate(()=>localStorage.clear());
 await login(owner,'/login');await page.getByTestId('tab-requests').click();
 const publish=page.getByTestId('publish-draft-'+draft.id);await publish.waitFor({timeout:30000});
 page.once('dialog',d=>d.accept());const published=page.waitForResponse(r=>r.url().endsWith('/api/leads/'+draft.id+'/publish')&&r.request().method()==='POST');await publish.click();assert.equal((await published).status(),200);
 const l=await D.collection('leads').findOne({id:draft.id});assert.equal(l.status,'active');assert.equal(l.publicationEvidence.customerId,owner.id);assert.equal(l.leadEmailIntentVersion,1);assert.equal(l.creditCost,9);assert.equal(await D.collection('lead_purchase_claims').countDocuments({leadId:draft.id}),0);
 assert.equal(await page.evaluate(async id=>(await fetch('/api/leads/'+id+'/publish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({consent:true,expectedUpdatedAt:null})})).status,draft.id),409);
 console.log('PASS marketplace browser: administrator draft and skill/price, private draft, denied admin/pro publication, qualified professional matching preference saved, verified customer confirmation, durable intent, no automatic charge, repeat denied');
}finally{await browser.close();await mongo.close();}
