import {isolatedTarget} from './isolated-target.mjs';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { MongoClient } from 'mongodb';
import bcrypt from 'bcryptjs';
import {currentPolicies,POLICY_FIELDS} from '../lib/legal-policies.mjs';

const {base,uri,dbName}=isolatedTarget();
const artifacts = fileURLToPath(new URL('../../generated-artifacts/media-browser/', import.meta.url));
const database = new MongoClient(uri);
const id = randomUUID();
const email = `media-browser-${id}@example.invalid`;
const password = randomBytes(24).toString('hex');
let browser;
let D;
let originalSettings;
let adminContext;
const ownMedia = [];
const errors = [];

try {
  await database.connect();
  D = database.db(dbName);
  originalSettings = await D.collection('landing_page_media_settings').findOne({ id: 'global' });
  const policies=await currentPolicies(D);
  await D.collection('users').insertOne({
    ...Object.fromEntries(policies.map(p=>[POLICY_FIELDS[p.slug],{version:p.version,at:new Date()}])),
    id, email, password: await bcrypt.hash(password, 10),
    name: 'Temporary browser test', role: 'admin', tokenVersion: 0, createdAt: new Date(),
  });
  await mkdir(artifacts, { recursive: true });
  const png = `${artifacts}/acceptance-browser.png`;
  await writeFile(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5E0AAAAASUVORK5CYII=', 'base64'));
  const clip = `${artifacts}/acceptance-browser.mp4`;
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=navy:s=320x180:d=4', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', clip]);
  const nixChromium = existsSync('/nix/store')
    ? readdirSync('/nix/store').find(name => name.includes('-playwright-chromium-cjk-'))
    : null;
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      (nixChromium ? `/nix/store/${nixChromium}/chrome-linux/chrome` : chromium.executablePath()),
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  adminContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const admin = await adminContext.newPage();
  admin.on('pageerror', error => errors.push(error.message));
  await admin.goto(`${base}/admin/login`);
  await admin.locator('#auth-email').fill(email);
  await admin.locator('#auth-password').fill(password);
  await admin.getByTestId('auth-submit-btn').click();
  await admin.waitForURL('**/admin/dashboard', { timeout: 30000 });
  await admin.getByTestId('admin-tab-landing-media').click();
  await admin.getByTestId('admin-landing-media').waitFor();
  const uploaded = admin.waitForResponse(response => response.url().endsWith('/api/admin/landing-media/upload') && response.request().method() === 'POST');
  await admin.getByTestId('landing-media-upload-input').setInputFiles([png, clip]);
  const uploadResult = await (await uploaded).json();
  assert.equal(uploadResult.ok, true, uploadResult.error);
  ownMedia.push(...uploadResult.media.map(item => item.id));
  const [image, video] = uploadResult.media;
  const card = admin.getByTestId(`landing-media-card-${image.id}`);
  await card.getByLabel('Media title', { exact: true }).fill('Browser acceptance image');
  await card.getByLabel('Display duration (seconds)', { exact: true }).fill('3');
  await card.getByLabel('Transition (ms)', { exact: true }).fill('500');
  const saved = admin.waitForResponse(response => response.url().endsWith(`/api/admin/landing-media/${image.id}`) && response.request().method() === 'PATCH');
  await admin.getByTestId(`landing-media-save-${image.id}`).click();
  assert.equal((await saved).status(), 200);
  await admin.getByTestId('landing-media-save-settings').click();
  await admin.getByText('Slideshow settings saved.', { exact: true }).waitFor();
  await admin.reload();
  await admin.getByTestId('admin-tab-landing-media').click();
  assert.equal(await admin.getByTestId(`landing-media-card-${image.id}`).getByLabel('Media title', { exact: true }).inputValue(), 'Browser acceptance image');
  await admin.screenshot({ path: `${artifacts}/admin-library.jpg`, fullPage: true });
  console.log('PASS: signed-in media manager, image/video multi-upload, edit/save, live preview, and refresh persistence.');

  const publicContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await publicContext.newPage();
  page.on('pageerror', error => errors.push(error.message));
  // Delay the media API to reproduce the initial-load flash.
  let releaseMedia;
  const mediaGate = new Promise(resolve => { releaseMedia = resolve; });
  let markIntercepted;
  const intercepted = new Promise(resolve => { markIntercepted = resolve; });
  const mediaHandler = async route => {
    markIntercepted();
    await mediaGate;
    await route.continue();
  };
  await page.route('**/api/landing-media', mediaHandler);
  const mediaResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/landing-media' && response.request().method() === 'GET');
  // Attach a rejection handler immediately; the awaited result below still fails the test.
  mediaResponse.catch(() => {});
  try {
    const catalogResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/services' && response.request().method() === 'GET');
    catalogResponse.catch(() => {});
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    const catalog = await catalogResponse;
    assert.equal(catalog.status(), 200);
    const services = await catalog.json();
    assert.ok(Array.isArray(services), 'live service catalog must be an array');
    assert.ok(services.some(service => service.slug === 'plumbing-pipefitting' && service.name === 'Plumbing & Pipefitting'), 'seeded plumbing service must be available');
    await page.getByTestId('hero-search-card').waitFor({ state: 'visible' });
    await verifyProductionAssets(page,base);
    await Promise.race([intercepted, mediaResponse.then(() => { throw Error('Media response arrived before interception'); })]);
    const background = page.getByTestId('landing-media-background');
    assert.equal(await background.locator('img, video').count(), 0,
      'no fallback image or video while configured media is loading');
    assert.equal(await page.getByTestId('hero-zip-input').isEnabled(), true);
  } finally {
    releaseMedia();
    // Drain the actual response and in-flight handler before removing interception.
    // Do not ignore route errors: unexpected request failures must fail acceptance.
    try {
      assert.equal((await mediaResponse).status(), 200);
    } finally {
      await page.unrouteAll({ behavior: 'wait' });
    }
  }
  await page.getByTestId('hero-service-select').click();
  await page.getByRole('option', { name: 'Plumbing & Pipefitting', exact: true }).click();
  assert.equal(await page.getByTestId('hero-service-select').innerText(), 'Plumbing & Pipefitting');
  await page.getByTestId('hero-zip-input').fill('30309');
  const searched = page.waitForResponse(response => new URL(response.url()).pathname === '/api/pros' && new URL(response.url()).searchParams.get('zip') === '30309' && new URL(response.url()).searchParams.get('service') === 'plumbing-pipefitting');
  await page.getByTestId('hero-find-pros-btn').click();
  assert.equal((await searched).status(), 200);
  await page.locator('#results').waitFor();
  console.log('PASS: existing service dropdown, ZIP entry, Find Pros submission, and results region.');

  // The existing AI endpoint intentionally requires a signed-in account.
  const aiPage = await adminContext.newPage();
  await aiPage.goto(base);
  await aiPage.getByTestId('ai-describe-toggle').click();
  await aiPage.getByTestId('ai-describe-input').fill('My kitchen sink is leaking and I need a plumber this week');
  const classified = aiPage.waitForResponse(response => response.url().endsWith('/api/classify-job'), { timeout: 60000 });
  aiPage.once('dialog',dialog=>dialog.accept());
  await aiPage.getByTestId('ai-classify-btn').click();
  const classification = await classified;
  assert.equal(classification.status(), 503);
  const classificationBody = await classification.json();
  assert.match(classificationBody.error,/not configured/i);
  console.log('PASS: isolated AI provider unavailable without fabricated classification.');
  await aiPage.close();

  // Provider success is fixture-driven at the browser boundary. Backend mock
  // transport + real Mongo qualification runs separately, never a live key.
  const trade=await D.collection('services').findOne({slug:'plumbing-pipefitting',active:{$ne:false}});
  assert.ok(trade?.id);
  const skill=await D.collection('skills').findOne({serviceId:trade.id,active:{$ne:false}});
  assert.ok(skill?.id,'fixture catalog must contain a plumbing skill');
  const jobPage=await adminContext.newPage();
  await jobPage.goto(base+'/jobs/new');
  const description='Repair a leaking pipe; synthetic browser fixture';
  await jobPage.getByTestId('job-description-input').fill(description);
  assert.equal(await jobPage.getByTestId('classify-btn').isDisabled(),true);
  let mockCalls=0;
  const fixtureHandler=async route=>{
    mockCalls++;
    const body=route.request().postDataJSON();
    assert.equal(body.description,description);assert.equal(body.consent,true);
    await route.fulfill({status:200,json:{ok:true,tradeId:trade.id,requiredSkillIds:[skill.id],industry:trade.slug,timing:'This week',followUp:null}});
  };
  await jobPage.route('**/api/classify-job',fixtureHandler);
  await jobPage.getByTestId('groq-consent').click();
  await jobPage.getByTestId('classify-btn').click();
  await jobPage.getByTestId('job-skill-'+skill.id).waitFor();
  assert.equal(await jobPage.getByTestId('job-skill-'+skill.id).getAttribute('data-state'),'checked');
  assert.equal(await jobPage.getByTestId('classify-details-input').inputValue(),description);
  assert.equal(await jobPage.getByTestId('classify-budget-select').innerText(),'');
  await jobPage.getByTestId('job-skill-'+skill.id).click();
  assert.equal(await jobPage.getByTestId('job-skill-'+skill.id).getAttribute('data-state'),'unchecked');
  await jobPage.getByTestId('next-to-contact-btn').click();
  await jobPage.getByTestId('back-to-classify-btn').waitFor();
  assert.equal(mockCalls,1);
  await jobPage.close();
  const manual=await publicContext.newPage();
  await manual.goto(base+'/jobs/new');
  let manualCalls=0;
  await manual.route('**/api/classify-job',async route=>{manualCalls++;await route.abort();});
  await manual.getByTestId('job-description-input').fill(description);
  await manual.getByTestId('manual-classify-btn').click();
  await manual.getByTestId('classify-service-select').click();
  await manual.getByRole('option',{name:trade.name,exact:true}).click();
  await manual.getByTestId('job-skill-'+skill.id).click();
  await manual.getByTestId('next-to-contact-btn').click();
  await manual.getByTestId('back-to-classify-btn').waitFor();
  assert.equal(manualCalls,0);
  await manual.close();
  console.log('PASS mock AI browser review, consent, editable skill and budget independence; manual guest path without AI calls');
  await admin.getByRole('tab',{name:'System Status',exact:true}).click();
  const usagePanel=admin.getByTestId('admin-groq-usage');
  await usagePanel.getByText('Provider attempts',{exact:true}).waitFor();
  await usagePanel.getByText('Recorded responses',{exact:true}).waitFor();
  console.log('PASS admin Groq usage dashboard with actual isolated API');

  // Check real autoplay/background timing without altering public business data.
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector('[data-testid="landing-media-background"] img')?.complete);
  await page.waitForTimeout(4500);
  const videoNode = page.locator('[data-testid="landing-media-background"] video').first();
  await videoNode.waitFor({ timeout: 10000 });
  await page.waitForFunction(() => {
    const video = document.querySelector('[data-testid="landing-media-background"] video');
    return !!video && !video.paused && video.currentTime > 0;
  }, { timeout: 10000 });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(700);
  assert.equal(await videoNode.evaluate(video => video.paused), true);
  console.log('PASS: slideshow advanced to muted video and paused it outside the hero viewport.');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(base);
  await page.waitForTimeout(1200);
  assert.equal(await page.locator('[data-testid="landing-media-background"] video').count(), 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  await page.waitForTimeout(1200);
  assert.equal(await page.locator('[data-testid="landing-media-background"] video').count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.getByTestId('hero-zip-input').fill('30309');
  await page.getByTestId('hero-find-pros-btn').click();
  await page.locator('#results').waitFor();
  await page.screenshot({ path: `${artifacts}/mobile-search.jpg` });
  console.log('PASS: reduced motion and mobile use still images; mobile search remains usable without horizontal overflow.');

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(base);
  await page.getByRole('button', { name: 'Toggle dark mode', exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${artifacts}/dark-home.jpg` });
  assert.equal(await page.locator('html').evaluate(html => html.classList.contains('dark')), true);
  console.log('PASS: dark theme remains functional.');
  assert.deepEqual(errors, [], 'no uncaught browser exceptions');
} finally {
  if (adminContext) {
    for (const context of browser.contexts()) {
      for (const page of context.pages()) await page.close();
    }
    for (const mediaId of ownMedia) {
      await adminContext.request.delete(`${base}/api/admin/landing-media/${mediaId}`);
    }
  }
  if (D) {
    // Only remove the temporary account; restore the original slideshow settings.
    await D.collection('users').deleteOne({ id });
    if (originalSettings) await D.collection('landing_page_media_settings').replaceOne({ id: 'global' }, originalSettings, { upsert: true });
    else await D.collection('landing_page_media_settings').deleteOne({ id: 'global' });
  }
  if (browser) await browser.close();
  await database.close();
}

async function verifyProductionAssets(page,base){
 const href=await page.locator('link[rel="manifest"]').getAttribute('href');assert.ok(href);
 const manifestUrl=new URL(href,base);assert.equal(manifestUrl.origin,new URL(base).origin);
 const response=await page.request.get(manifestUrl.href);assert.equal(response.status(),200);assert.match(response.headers()['content-type']||'',/json/i);
 const manifest=await response.json();assert.equal(manifest.name,'PunchListings');assert.ok(manifest.icons?.length);
 for(const icon of manifest.icons){const u=new URL(icon.src,base);assert.equal(u.origin,new URL(base).origin);const r=await page.request.get(u.href);assert.equal(r.status(),200);assert.match(r.headers()['content-type']||'',/^image\//);assert.ok((await r.body()).length>0);}
 const urls=await page.locator('script[src]').evaluateAll(nodes=>[...new Set(nodes.map(n=>n.src).filter(src=>new URL(src).pathname.startsWith('/_next/static/')&&new URL(src).pathname.endsWith('.js')))]);
 assert.ok(urls.length>0&&urls.length<=80,'expected bounded initial production chunks');
 for(const url of urls){assert.equal(new URL(url).origin,new URL(base).origin);const r=await page.request.get(url);assert.equal(r.status(),200);assert.match(r.headers()['content-type']||'',/javascript|ecmascript/i);const bytes=await r.body();assert.ok(bytes.length>0&&!/^\s*<!doctype html/i.test(bytes.subarray(0,80).toString()));}
 console.log('PASS production manifest, icons and '+urls.length+' initial JavaScript chunks');
}
