import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { isolatedTarget } from './isolated-target.mjs';

const fixture = JSON.parse(await readFile(process.env.STAGING_BROWSER_FIXTURE, 'utf8'));
const { base, dbName } = isolatedTarget();
assert.equal(fixture.dbName, dbName);

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || chromium.executablePath(),
  args: ['--no-sandbox'],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  timezoneId: 'UTC',
});
const page = await context.newPage();
const errors = [];
const checks = [];
page.on('pageerror', (error) => errors.push(error.message));

async function loginOn(targetPage, account, path, destination) {
  await targetPage.goto(base + path);
  await targetPage.locator('#auth-email').fill(account.email);
  await targetPage.locator('#auth-password').fill(account.password);
  await targetPage.getByTestId('auth-submit-btn').click();
  await targetPage.waitForURL((url) => new URL(url).pathname === destination, { timeout: 30000 });
}

async function login(account, path, destination) {
  await loginOn(page, account, path, destination);
}

async function clearSession() {
  await context.clearCookies();
  await page.evaluate(() => localStorage.clear());
}

try {
  await login(fixture.accounts.client, '/login', '/client/dashboard');
  await page.getByRole('heading', { name: /Welcome back/ }).waitFor({ timeout: 30000 });
  for (const [tab, content] of [
    ['My Profile', 'client-profile-editor'],
    ['Map', 'client-map-tab'],
    ['My Team'],
    ['Appointments', 'schedule-calendar'],
    ['Requests'],
    ['Estimates'],
    ['Invoices'],
    ['Inspiration'],
    ['Overview'],
  ]) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    if (content) {
      await page.getByTestId(content).waitFor({ timeout: 30000 });
    } else {
      await page.getByRole('tabpanel').filter({ visible: true }).waitFor({ timeout: 30000 });
    }
    assert.equal(await page.getByRole('tab', { name: tab, exact: true }).getAttribute('aria-selected'), 'true');
  }
  checks.push('client dashboard renders and switches among profile, map, team, appointments, requests, documents, inspiration and overview tabs');

  await page.getByRole('button', { name: '+ New request' }).click();
  await page.getByTestId('modal-submit-btn').click();
  await page.getByText('Please complete the required fields', { exact: true }).waitFor();

  let leadPayload;
  await page.route('**/api/leads', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    leadPayload = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({ id: 'react19-browser-lead', status: 'active' }),
    });
  });
  await page.route('**/api/pros?*', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ pros: [] }),
  }));
  await page.getByTestId('modal-name').fill('Browser Test Client');
  await page.getByTestId('modal-email').fill('browser-client@staging.invalid');
  await page.getByTestId('modal-phone').fill('4045550100');
  await page.getByTestId('modal-zip').fill('30308');
  await page.getByTestId('modal-service-select').click();
  await page.getByRole('option').first().click();
  await page.getByTestId('modal-details').fill('React 19 dashboard form acceptance.');
  await page.getByTestId('modal-consent').click();
  await page.getByTestId('modal-submit-btn').click();
  await page.getByTestId('done-screen').waitFor({ timeout: 30000 });
  assert.equal(leadPayload?.name, 'Browser Test Client');
  assert.equal(leadPayload?.email, 'browser-client@staging.invalid');
  assert.equal(leadPayload?.zip, '30308');
  assert.equal(leadPayload?.clientId, fixture.accounts.client.id);
  assert.ok(leadPayload?.serviceId);
  assert.equal(leadPayload?.consent, true);
  checks.push('client request form blocks incomplete submission and submits a valid request with the signed-in client identity');

  await clearSession();
  await login(fixture.accounts.pro, '/pro/login', '/pro/dashboard');
  const proProfile = await page.evaluate(() => JSON.parse(localStorage.getItem('pl_profile') || 'null'));
  assert.ok(proProfile?.id);
  await page.route(/\/api\/leads$/, (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([{
      id: 'new-tab-lead-browser-lead',
      serviceSlug: 'plumbing',
      revealedBy: [proProfile.id],
      address: '123 Test Street',
      zip: '30303',
      name: 'Browser Test Client',
      phone: '4045550100',
      email: 'browser-client@staging.invalid',
      createdAt: new Date().toISOString(),
    }]),
  }));
  await page.route(/\/api\/leads\?/, (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      leads: [{
        id: 'new-tab-map-browser-lead',
        serviceSlug: 'plumbing',
        revealedBy: [proProfile.id],
        address: '123 Test Street',
        city: 'Atlanta',
        state: 'GA',
        zip: '30303',
        lat: 33.75,
        lng: -84.39,
      }],
    }),
  }));
  await page.goto(`${base}/pro/dashboard?tab=profile`);
  await page.getByTestId('google-reviews-card').waitFor({ timeout: 30000 });
  await page.getByTestId('google-place-search').waitFor({ timeout: 30000 });
  await page.getByTestId('google-preview-btn').waitFor({ timeout: 30000 });
  await page.getByTestId('share-btn').click();
  const shareLink = page.getByRole('link', {
    name: 'X / Twitter (opens in a new tab)',
    exact: true,
  });
  await shareLink.waitFor();
  assert.equal(await shareLink.getAttribute('target'), '_blank');
  assert.match(await shareLink.getAttribute('rel'), /\bnoopener\b/);
  assert.match(await shareLink.getAttribute('rel'), /\bnoreferrer\b/);
  checks.push('Google review search and preview controls render; social share links retain safe new-tab attributes');
  for (const [tab, content] of [
    ['Estimates'],
    ['Invoices'],
    ['Guarantees', 'guarantee-stat-active'],
    ['Recurring', 'Recurring invoices'],
    ['Schedule', 'schedule-calendar'],
    ['Map', 'pro-map-tab'],
    ['Reviews'],
    ['Leads'],
  ]) {
    await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
    if (content === 'schedule-calendar' || content === 'pro-map-tab' || content === 'guarantee-stat-active') {
      await page.getByTestId(content).waitFor({ timeout: 30000 });
    } else if (content) {
      await page.getByText(content, { exact: false }).first().waitFor({ timeout: 30000 });
    } else {
      await page.getByRole('tabpanel').filter({ visible: true }).waitFor({ timeout: 30000 });
    }
    assert.equal(await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).getAttribute('aria-selected'), 'true');
  }
  checks.push('professional dashboard renders and switches among estimates, invoices, guarantees, recurring, schedule, map, reviews and leads tabs');

  const leadMapLink = page.getByRole('link', { name: 'Map (opens in a new tab)', exact: true });
  await leadMapLink.waitFor({ timeout: 30000 });
  assert.equal(await leadMapLink.getAttribute('target'), '_blank');
  assert.match(await leadMapLink.getAttribute('rel'), /\bnoopener\b/);
  assert.match(await leadMapLink.getAttribute('rel'), /\bnoreferrer\b/);
  checks.push('lead-card map links announce the new tab and retain safe link attributes');

  await page.getByRole('tab', { name: /^Map/ }).click();
  await page.getByTestId('map-view-leads').click();
  const directionsLink = page.getByRole('link', {
    name: 'Get Directions (opens in a new tab)',
    exact: true,
  });
  await directionsLink.waitFor({ timeout: 30000 });
  assert.equal(await directionsLink.getAttribute('target'), '_blank');
  assert.match(await directionsLink.getAttribute('rel'), /\bnoopener\b/);
  assert.match(await directionsLink.getAttribute('rel'), /\bnoreferrer\b/);
  checks.push('map directions announce the new tab and retain safe link attributes');

  await page.getByRole('tab', { name: /^Schedule/ }).click();
  await page.getByTestId('schedule-calendar').waitFor({ timeout: 30000 });
  await page.getByTestId('add-appt-btn').click();
  await page.getByTestId('add-appt-form').waitFor();
  const scheduledDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  await page.getByTestId('add-appt-date').fill(scheduledDate);
  await page.getByTestId('add-appt-service').fill('React 19 schedule form acceptance');
  let appointmentPayload;
  await page.route('**/api/schedule/appointments', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    appointmentPayload = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ appointment: { id: 'react19-browser-appointment' } }),
    });
  });
  const appointmentResponse = page.waitForResponse((response) =>
    response.url().includes('/api/schedule/appointments') && response.request().method() === 'POST',
  );
  await page.getByTestId('add-appt-submit').click();
  assert.equal((await appointmentResponse).status(), 200);
  assert.equal(appointmentPayload?.date, scheduledDate);
  assert.equal(appointmentPayload?.service, 'React 19 schedule form acceptance');
  assert.equal(appointmentPayload?.proId, proProfile.id);
  await page.getByTestId('add-appt-form').waitFor({ state: 'detached' });
  checks.push('professional schedule form submits its selected date and service and closes after a successful response');

  await page.route(new RegExp(`/api/pros/${proProfile.id}$`), async (route) => {
    const response = await route.fetch();
    const profile = await response.json();
    profile.portfolio = ['https://example.invalid/browser-portfolio-image.jpg'];
    await route.fulfill({ response, json: profile });
  });
  await page.goto(`${base}/pro/${proProfile.id}?tab=portfolio`);
  await page.getByTestId('portfolio-thumb-0').click();
  const openOriginalLink = page.getByRole('link', {
    name: 'Open original (opens in a new tab)',
    exact: true,
  });
  await openOriginalLink.waitFor({ timeout: 30000 });
  assert.equal(await openOriginalLink.getAttribute('target'), '_blank');
  assert.match(await openOriginalLink.getAttribute('rel'), /\bnoopener\b/);
  assert.match(await openOriginalLink.getAttribute('rel'), /\bnoreferrer\b/);
  checks.push('portfolio original link announces the new tab and retains safe link attributes');

  await clearSession();
  await login(fixture.accounts.admin, '/admin/login', '/admin/dashboard');
  await page.getByRole('tab', { name: 'Referral Reconciliation', exact: true }).click();
  await page.getByRole('heading', { name: 'Historical review candidates', exact: true }).waitFor({ timeout: 30000 });
  for (const kind of ['payment', 'referral', 'refund', 'leadDebit', 'leadAccess']) {
    const exportLink = page.getByRole('link', {
      name: `Export ${kind} review page (JSON) (opens in a new tab)`,
      exact: true,
    });
    await exportLink.waitFor({ timeout: 30000 });
    assert.equal(await exportLink.getAttribute('target'), '_blank');
    assert.match(await exportLink.getAttribute('rel'), /\bnoreferrer\b/);
  }
  checks.push('administrator exports announce new tabs and retain safe link attributes');

  await clearSession();
  let sessionCheckRequests = 0;
  const failSessionCheckOnce = async (route) => {
    sessionCheckRequests++;
    if (sessionCheckRequests === 1) {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Authentication check failed' }),
      });
      return;
    }
    await route.continue();
  };
  await page.route('**/api/auth/me', failSessionCheckOnce);
  await page.goto(`${base}/admin/dashboard`);
  await page.getByRole('heading', {
    name: 'Admin dashboard temporarily unavailable',
    exact: true,
  }).waitFor({ timeout: 30000 });
  assert.equal(new URL(page.url()).pathname, '/admin/dashboard');
  await page.getByRole('button', { name: 'Retry session check', exact: true }).click();
  await page.waitForURL((url) => new URL(url).pathname === '/admin/login', { timeout: 30000 });
  assert.equal(sessionCheckRequests, 2);
  await page.unroute('**/api/auth/me', failSessionCheckOnce);
  checks.push('admin dashboard shows a retryable error on session-service failure and redirects only after a real 401');

  await page.goto(base + '/react19-test');
  await page.getByRole('heading', { name: 'Calendar form test' }).waitFor();
  await page.getByRole('button', { name: 'Submit selected date' }).click();
  await page.getByRole('alert').getByText('Choose a date before submitting.').waitFor();
  await page.locator('[data-testid="calendar-picker"] button[data-day="5/15/2030"]').click();
  await page.getByRole('button', { name: 'Submit selected date' }).click();
  await page.getByTestId('submitted-date').getByText('2030-05-15').waitFor();
  checks.push('shared calendar component validates empty selection and returns the chosen date through form submission');

  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ checks, errors }, null, 2));
} finally {
  await browser.close();
}
