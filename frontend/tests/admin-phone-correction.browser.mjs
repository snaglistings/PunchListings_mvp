import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { chromium } from 'playwright';
import { isolatedTarget } from './isolated-target.mjs';

const fixture = JSON.parse(await readFile(process.env.STAGING_BROWSER_FIXTURE, 'utf8'));
const { base, dbName, uri } = isolatedTarget();
assert.equal(fixture.dbName, dbName);
assert.ok(fixture.phoneCorrectionAccount);

const mongo = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || chromium.executablePath(),
  args: ['--no-sandbox'],
});
const adminContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const adminPage = await adminContext.newPage();
const clientContext = await browser.newContext();
const clientPage = await clientContext.newPage();
const errors = [];
const checks = [];
adminPage.on('pageerror', (error) => errors.push(error.message));
clientPage.on('pageerror', (error) => errors.push(error.message));

async function login(page, account, path, destination) {
  await page.goto(`${base}${path}`);
  await page.locator('#auth-email').fill(account.email);
  await page.locator('#auth-password').fill(account.password);
  await page.getByTestId('auth-submit-btn').click();
  await page.waitForURL((url) => new URL(url).pathname === destination, { timeout: 30000 });
}

try {
  await mongo.connect();
  const D = mongo.db(dbName);

  let sessionChecks = 0;
  const failOnce = async (route) => {
    sessionChecks++;
    if (sessionChecks === 1) {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Authentication check failed' }),
      });
    } else {
      await route.continue();
    }
  };
  await adminPage.route('**/api/auth/me', failOnce);
  await adminPage.goto(`${base}/admin/dashboard`);
  await adminPage.getByRole('heading', {
    name: 'Admin dashboard temporarily unavailable',
    exact: true,
  }).waitFor({ timeout: 30000 });
  assert.equal(new URL(adminPage.url()).pathname, '/admin/dashboard');
  await adminPage.getByRole('button', { name: 'Retry session check', exact: true }).click();
  await adminPage.waitForURL((url) => new URL(url).pathname === '/admin/login', { timeout: 30000 });
  assert.equal(sessionChecks, 2);
  await adminPage.unroute('**/api/auth/me', failOnce);
  checks.push('session-service failure remains retryable and a real 401 redirects to admin login');

  await login(adminPage, fixture.accounts.admin, '/admin/login', '/admin/dashboard');
  await login(clientPage, fixture.phoneCorrectionAccount, '/login', '/client/dashboard');
  assert.equal(
    await clientPage.evaluate(async () => (await fetch('/api/auth/me', { cache: 'no-store' })).status),
    200,
  );
  checks.push('synthetic client receives a valid session before correction');

  await adminPage.getByRole('tab', { name: 'Users', exact: true }).click();
  await adminPage.getByTestId('phone-mismatch-scan').click();
  const clientId = fixture.phoneCorrectionAccount.id;
  const correctionButton = adminPage.getByTestId(`phone-correction-${clientId}`);
  await correctionButton.waitFor({ timeout: 30000 });
  await correctionButton.click();
  await adminPage.getByTestId('phone-correction-dialog').waitFor();
  await adminPage.getByTestId('phone-correction-value').fill('+14705550100');
  await adminPage.getByTestId('phone-correction-identity-confirmed').check();

  const correctionResponse = adminPage.waitForResponse((response) => (
    response.url().includes(`/api/admin/users/${encodeURIComponent(clientId)}`)
      && response.request().method() === 'PATCH'
  ));
  await adminPage.getByTestId('phone-correction-save').click();
  assert.equal((await correctionResponse).status(), 200);
  await adminPage.getByText('Client phone records corrected', { exact: true }).waitFor({ timeout: 30000 });
  await correctionButton.waitFor({ state: 'detached', timeout: 30000 });
  checks.push('admin Users tab corrects the confirmed client records and removes the resolved mismatch');

  const user = await D.collection('users').findOne({ id: clientId });
  const profile = await D.collection('client_profiles').findOne({ userId: clientId });
  const audit = await D.collection('audit_logs').findOne(
    { action: 'client.phone.corrected', 'target.id': clientId },
    { sort: { at: -1 } },
  );
  assert.equal(user.phone, '+14705550100');
  assert.equal(profile.phone, '+14705550100');
  assert.equal(user.verifiedPhone, false);
  assert.equal(user.verifiedPhoneAt, null);
  assert.equal(user.verifiedPhoneDestination, null);
  assert.equal(profile.verifiedPhone, false);
  assert.equal(profile.verifiedPhoneAt, null);
  assert.equal(profile.verifiedPhoneDestination, null);
  assert.equal(user.tokenVersion, 5);
  assert.ok(audit);
  assert.doesNotMatch(JSON.stringify(audit), /14045550100|16785550100|14705550100/);
  checks.push('database records, verification reset, session version, and redacted audit match the correction');

  assert.equal(
    await clientPage.evaluate(async () => (await fetch('/api/auth/me', { cache: 'no-store' })).status),
    401,
  );
  checks.push('correction invalidates the client session issued before the phone changed');

  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ checks, errors }, null, 2));
} finally {
  await clientContext.close();
  await adminContext.close();
  await browser.close();
  await mongo.close();
}
