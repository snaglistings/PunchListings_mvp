import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { MongoClient } from 'mongodb';
import { acceptancePatch, currentPolicies } from '../lib/legal-policies.mjs';

const base = process.env.APP_ORIGIN;
const dbName = process.env.DB_NAME;
const uri = process.env.MONGO_URL;
assert.equal(process.env.APP_ENV, 'isolated');
assert.equal(process.env.CONFIRM_ISOLATED_STAGING, 'true');
assert.match(dbName || '', /^policy_staging_google_browser_[A-Za-z0-9_]+$/);
const parsedOrigin = new URL(base);
const parsedDb = new URL(uri);
assert.equal(parsedOrigin.hostname, '127.0.0.1');
assert.equal(parsedDb.hostname, '127.0.0.1');
assert.equal(parsedDb.port, '42491');
assert.equal(parsedDb.pathname, `/${dbName}`);

const mongo = new MongoClient(uri, { serverSelectionTimeoutMS: 3000 });
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || chromium.executablePath(),
  args: ['--no-sandbox'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const externalRequests = [];
page.on('request', (request) => {
  const url = new URL(request.url());
  if (['accounts.google.com', 'oauth2.googleapis.com', 'places.googleapis.com',
    'mybusinessaccountmanagement.googleapis.com',
    'mybusinessbusinessinformation.googleapis.com', 'mybusiness.googleapis.com',
  ].includes(url.hostname)) externalRequests.push(request.url());
});
await page.route('https://**/*', (route) => route.abort());

async function loginWithPassword(account, path, destination) {
  await page.goto(base + path);
  await page.getByTestId('auth-email-input').fill(account.email);
  await page.getByTestId('auth-password-input').fill(account.password);
  await page.getByTestId('auth-submit-btn').click();
  await page.waitForURL((url) => new URL(url).pathname === destination, { timeout: 30000 });
}

async function createGoogleAccount(path, role, name) {
  await page.goto(base + path);
  await page.getByTestId('auth-name-input').fill(name);
  if (role === 'pro') {
    await page.getByTestId('auth-business-input').fill(`${name} Services`);
    await page.getByTestId('auth-zip-input').fill('30303');
  }
  const googleButton = page.getByTestId('google-auth-btn');
  await googleButton.waitFor({ timeout: 30000 });
  assert.equal(await googleButton.isDisabled(), true, 'Google signup stays disabled until current policies are accepted');
  const checks = page.locator('[data-testid="policy-checks"] input[type="checkbox"]');
  assert.equal(await checks.count(), 3);
  await checks.nth(0).check();
  await checks.nth(1).check();
  await checks.nth(2).check();
  await page.getByText('Isolated synthetic provider; no Google account is contacted.').waitFor();
  await googleButton.click();
  const destination = role === 'pro' ? '/pro/dashboard' : '/client/dashboard';
  await page.waitForURL((url) => new URL(url).pathname === destination, { timeout: 30000 });
  const user = await page.evaluate(() => JSON.parse(localStorage.getItem('pl_user') || 'null'));
  assert.equal(user?.role, role);
  return user;
}

async function loginWithGoogle(path, role, destination) {
  await page.goto(base + path);
  const googleButton = page.getByTestId('google-auth-btn');
  await googleButton.waitFor({ timeout: 30000 });
  await page.getByText('Isolated synthetic provider; no Google account is contacted.').waitFor();
  await googleButton.click();
  await page.waitForURL((url) => new URL(url).pathname === destination, { timeout: 30000 });
  const user = await page.evaluate(() => JSON.parse(localStorage.getItem('pl_user') || 'null'));
  assert.equal(user?.role, role);
  return user;
}

async function signOut() {
  const user = await page.evaluate(() => JSON.parse(localStorage.getItem('pl_user') || 'null'));
  const firstName = user?.name?.split(' ')[0] || 'Me';
  await page.getByRole('button', { name: new RegExp(`^${firstName}`) }).click();
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
  await page.waitForURL((url) => new URL(url).pathname === '/', { timeout: 30000 });
  assert.equal(await page.evaluate(() => localStorage.getItem('pl_user')), null);
}

try {
  await mongo.connect();
  const D = mongo.db(dbName);
  const replica = await mongo.db('admin').command({ hello: 1 });
  assert.equal(replica.setName, 'pl_google_browser');
  assert.equal(replica.isWritablePrimary, true);
  const proAccount = await D.collection('users').findOne({
    email: 'pro1@example.com', role: 'pro',
  });
  assert.ok(proAccount, 'the isolated seed contains the professional fixture');
  const policies = await currentPolicies(D);
  await D.collection('users').updateOne(
    { _id: proAccount._id, id: proAccount.id },
    { $set: {
      ...acceptancePatch(Object.fromEntries(policies.map((policy) => [policy.slug, policy.version])), policies),
      verifiedEmail: true,
      verifiedEmailAt: new Date(),
      verifiedEmailDestination: proAccount.email,
    } },
  );
  const originalReviewCount = await D.collection('reviews').countDocuments();
  const originalNativeIdentityCount = await D.collection('google_auth_identities').countDocuments();

  await page.goto(base + '/signup');
  await page.getByTestId('google-auth-btn').waitFor({ timeout: 30000 });
  assert.equal(await page.getByTestId('google-auth-btn').isDisabled(), true);
  const client = await createGoogleAccount('/signup', 'client', 'Synthetic Browser Client');
  const registeredClient = await D.collection('users').findOne({ id: client.id });
  assert.equal(registeredClient?.verifiedEmail, false);
  const clientIdentity = await D.collection('google_auth_identities').findOne({
    userId: client.id, status: 'linked', mocked: true, mode: 'mock',
  });
  assert.ok(clientIdentity);
  assert.equal(await D.collection('google_business_associations').countDocuments({ userId: client.id }), 0);
  await signOut();

  const existingClientLogin = await loginWithGoogle('/login', 'client', '/client/dashboard');
  assert.equal(existingClientLogin.id, client.id, 'Google login resolves only the identity created by signup');
  await signOut();

  await page.goto(base + '/api/auth/google/callback?state=invalid&code=invalid', {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForURL((url) => url.pathname === '/login' && url.searchParams.get('google') === 'unavailable');
  assert.equal(await page.evaluate(() => localStorage.getItem('pl_user')), null);

  const newPro = await createGoogleAccount('/pro/signup', 'pro', 'Synthetic Browser Pro');
  const registeredPro = await D.collection('users').findOne({ id: newPro.id });
  assert.equal(registeredPro?.verifiedEmail, false);
  assert.ok(await D.collection('google_auth_identities').findOne({
    userId: newPro.id, status: 'linked', mocked: true, mode: 'mock',
  }));
  await signOut();
  const existingProLogin = await loginWithGoogle('/pro/login', 'pro', '/pro/dashboard');
  assert.equal(existingProLogin.id, newPro.id);

  await page.goto(`${base}/pro/dashboard?tab=profile`);
  const placesCard = page.getByTestId('google-reviews-card');
  await placesCard.waitFor({ timeout: 30000 });
  await page.getByTestId('google-business-profile-settings').waitFor({ timeout: 30000 });
  await page.getByTestId('google-place-search').fill('synthetic business search');
  const businessSearch = page.waitForResponse((response) =>
    response.url().endsWith('/api/google/places/search') && response.request().method() === 'POST');
  await page.getByTestId('google-place-search-btn').click();
  assert.equal((await businessSearch).status(), 200);
  await page.getByTestId('google-place-select-synthetic-business-place-001').waitFor();
  await page.getByTestId('google-reviews-card').getByText('SYNTHETIC TEST DATA').waitFor();
  await page.getByTestId('google-place-select-synthetic-business-place-001').click();

  await page.getByTestId('google-place-search-kind').selectOption('address');
  await page.getByTestId('google-place-search').fill('synthetic address search');
  const addressSearch = page.waitForResponse((response) =>
    response.url().endsWith('/api/google/places/search') && response.request().method() === 'POST');
  await page.getByTestId('google-place-search-btn').click();
  assert.equal((await addressSearch).status(), 200);
  await page.getByTestId('google-place-select-synthetic-address-place-001').click();

  await page.getByTestId('google-place-id').fill('ChIJsyntheticfixture001');
  const reviewPreview = page.waitForResponse((response) =>
    response.url().includes('/google-reviews-import') && response.request().method() === 'POST');
  await page.getByTestId('google-preview-btn').click();
  assert.equal((await reviewPreview).status(), 200);
  await page.getByText('Synthetic fixture; not a customer review.').waitFor();

  await page.getByTestId('google-place-search').fill('one request beyond the budget');
  const overQuota = page.waitForResponse((response) =>
    response.url().endsWith('/api/google/places/search') && response.request().method() === 'POST');
  await page.getByTestId('google-place-search-btn').click();
  assert.equal((await overQuota).status(), 429);
  await page.getByRole('alert').filter({ hasText: 'daily Google Places request or spending limit' }).waitFor();
  const placesBudgetKey = createHash('sha256').update(newPro.id).digest('hex');
  const placesUsage = await D.collection('google_places_usage').findOne({
    scope: 'account', accountKey: placesBudgetKey,
  });
  assert.equal(placesUsage?.totalRequests, 3, 'only the three actual mock attempts are charged');
  assert.equal(await D.collection('reviews').countDocuments(), originalReviewCount);
  assert.equal(await D.collection('google_auth_identities').countDocuments(), originalNativeIdentityCount + 2);
  assert.equal(await D.collection('google_business_associations').countDocuments({ userId: newPro.id }), 0);
  await signOut();

  await loginWithPassword({ email: proAccount.email, password: 'pro123' }, '/pro/login', '/pro/dashboard');
  await page.goto(`${base}/pro/dashboard?tab=profile`);
  const linkPanel = page.getByTestId('google-account-link');
  await linkPanel.waitFor({ timeout: 30000 });
  await page.getByText('SYNTHETIC TEST DATA — no Google account is linked.').waitFor();
  await page.getByLabel('Current password').fill('pro123');
  const linkNavigation = page.waitForNavigation({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Link Google account', exact: true }).click();
  await linkNavigation;
  assert.equal(new URL(page.url()).pathname, '/pro/dashboard');
  await page.goto(`${base}/pro/dashboard?tab=profile`);
  await page.getByText('SYNTHETIC TEST DATA — linked identity only; no Google account is contacted.').waitFor();
  const linkedProIdentity = await D.collection('google_auth_identities').findOne({
    userId: proAccount.id, status: 'linked', mocked: true, mode: 'mock',
  });
  assert.ok(linkedProIdentity, 'linking uses the current account email and persists a visibly synthetic identity');
  const identitiesAfterSignInLink = await D.collection('google_auth_identities').countDocuments();

  const nativeReviewsBeforeBusiness = await D.collection('reviews').countDocuments();
  await page.getByTestId('google-business-connect').click();
  const locationSelect = page.getByTestId('google-business-location');
  await locationSelect.waitFor({ timeout: 30000 });
  await locationSelect.selectOption({ index: 1 });
  await page.getByTestId('google-business-select').click();
  await page.getByText('Connected', { exact: true }).waitFor({ timeout: 30000 });
  await page.getByTestId('google-business-preview').click();
  await page.getByText('Synthetic preview only; this is not a customer review.').waitFor();
  const businessAssociation = await D.collection('google_business_associations').findOne({
    userId: proAccount.id, mode: 'mock', mocked: true, status: 'active',
  });
  assert.ok(businessAssociation);
  assert.equal(await D.collection('google_auth_identities').countDocuments(), identitiesAfterSignInLink);
  assert.equal(await D.collection('reviews').countDocuments(), nativeReviewsBeforeBusiness);

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByTestId('google-business-disconnect').click();
  await page.getByText('The Business Profile is disconnected from Punchlistings.').waitFor({ timeout: 30000 });
  const revokedAssociation = await D.collection('google_business_associations').findOne({
    _id: businessAssociation._id,
  });
  assert.equal(revokedAssociation?.status, 'revoked');
  assert.equal(revokedAssociation?.refreshTokenEncrypted, undefined);
  assert.equal(await D.collection('reviews').countDocuments(), originalReviewCount);
  assert.deepEqual(externalRequests, [], 'the browser acceptance made no third-party requests');

  console.log('PASS isolated browser acceptance: Google client/pro signup and existing login, consent, invalid callback, logout, same-email link, isolated Places address/business search, synthetic review preview, quota exhaustion, separate Business Profile attach/preview/revoke, and unchanged native review records.');
} finally {
  await browser.close();
  await mongo.close();
}
