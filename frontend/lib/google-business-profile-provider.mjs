import { googleOidcConfig } from './google-oidc.mjs';
import { assertGoogleRefreshTokenKey } from './google-business-profile-crypto.mjs';

export class GoogleBusinessProfileError extends Error {
  constructor(code, status = 502) {
    super(code);
    this.name = 'GoogleBusinessProfileError';
    this.code = code;
    this.status = status;
  }
}

const fail = (code, status) => { throw new GoogleBusinessProfileError(code, status); };
const ACCOUNT_NAME = /^accounts\/[A-Za-z0-9_-]{1,128}$/;
const LOCATION_NAME = /^accounts\/[A-Za-z0-9_-]{1,128}\/locations\/[A-Za-z0-9_-]{1,128}$/;
const BUSINESS_SCOPE = 'https://www.googleapis.com/auth/business.manage';

export function googleBusinessProfileConfig(env = process.env) {
  const mock = env.APP_ENV === 'isolated' && env.CONFIRM_ISOLATED_STAGING === 'true' &&
    env.GOOGLE_BUSINESS_MODE === 'mock' && env.GOOGLE_BUSINESS_ENABLED === 'true' &&
    env.GOOGLE_BUSINESS_LIVE_APPROVED === 'false' &&
    !env.GOOGLE_BUSINESS_CLIENT_SECRET && !env.GOOGLE_BUSINESS_TOKEN_ENCRYPTION_KEY;
  if (mock) return Object.freeze({ mode: 'mock', origin: 'http://localhost' });
  if (env.APP_ENV !== 'production' || env.NODE_ENV !== 'production' ||
      env.GOOGLE_BUSINESS_MODE !== 'live' || env.GOOGLE_BUSINESS_ENABLED !== 'true' ||
      env.GOOGLE_BUSINESS_LIVE_APPROVED !== 'true' ||
      env.GOOGLE_BUSINESS_SCOPE_APPROVED !== 'true' ||
      env.GOOGLE_BUSINESS_STORAGE_QUALIFIED !== 'true') return null;
  let oidc;
  try {
    oidc = googleOidcConfig(env, 'business');
    assertGoogleRefreshTokenKey(env);
  } catch {
    return null;
  }
  if (!oidc) return null;
  return Object.freeze({ mode: 'live', origin: oidc.origin, oidc });
}

export function googleBusinessMockLocations() {
  return [{
    accountName: 'accounts/mock-account',
    accountTitle: 'Synthetic Business Account',
    locationName: 'accounts/mock-account/locations/mock-location',
    locationTitle: 'Synthetic Business Location',
    placeId: 'mock-place-id',
    mocked: true,
  }];
}

async function boundedJson(response, maxBytes = 262144) {
  if (!response?.ok || !response.body) fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) fail('GOOGLE_BUSINESS_RESPONSE_TOO_LARGE');
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {
    fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE');
  return data;
}

async function requestJson(url, { accessToken, fetchImpl = globalThis.fetch, ...options } = {}) {
  let parsed;
  try { parsed = new URL(url); } catch { fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE'); }
  if (!['mybusinessaccountmanagement.googleapis.com', 'mybusinessbusinessinformation.googleapis.com',
    'mybusiness.googleapis.com', 'oauth2.googleapis.com'].includes(parsed.hostname) ||
      parsed.protocol !== 'https:' || typeof fetchImpl !== 'function') {
    fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE');
  }
  const headers = new Headers(options.headers || {});
  headers.set('Accept', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  let response;
  try {
    response = await fetchImpl(parsed.href, {
      ...options, headers, redirect: 'error', cache: 'no-store',
      signal: options.signal || AbortSignal.timeout(7000),
    });
  } catch {
    fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE');
  }
  return boundedJson(response);
}

export async function refreshGoogleBusinessAccessToken({
  refreshToken, env = process.env, fetchImpl = globalThis.fetch,
} = {}) {
  const config = googleBusinessProfileConfig(env);
  if (!config || config.mode !== 'live' || typeof refreshToken !== 'string' ||
      !refreshToken || refreshToken.length > 8192) fail('GOOGLE_BUSINESS_DISABLED', 503);
  const body = new URLSearchParams({
    client_id: config.oidc.clientId,
    client_secret: config.oidc.secret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const response = await requestJson('https://oauth2.googleapis.com/token', {
    method: 'POST', body, fetchImpl,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  if (typeof response.access_token !== 'string' || !response.access_token ||
      !Number.isSafeInteger(response.expires_in) ||
      response.expires_in < 60 || response.expires_in > 3600) {
    fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE');
  }
  return response.access_token;
}

export async function listGoogleBusinessLocations(accessToken, { fetchImpl = globalThis.fetch } = {}) {
  if (typeof accessToken !== 'string' || !accessToken || accessToken.length > 8192) {
    fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE');
  }
  const accounts = await requestJson(
    'https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=100',
    { accessToken, fetchImpl },
  );
  if (!Array.isArray(accounts.accounts) || accounts.accounts.length > 100) {
    fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE');
  }
  const locations = [];
  for (const account of accounts.accounts) {
    if (!ACCOUNT_NAME.test(account?.name || '') ||
        typeof account.accountName !== 'string' && typeof account.name !== 'string') {
      fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE');
    }
    let pageToken = '';
    for (let page = 0; page < 3; page += 1) {
      const url = new URL(`https://mybusinessbusinessinformation.googleapis.com/v1/${account.name}/locations`);
      url.searchParams.set('readMask', 'title,metadata.placeId');
      url.searchParams.set('pageSize', '100');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const result = await requestJson(url.href, { accessToken, fetchImpl });
      if (!Array.isArray(result.locations) || result.locations.length > 100) {
        fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE');
      }
      for (const item of result.locations) {
        if (!LOCATION_NAME.test(item?.name || '') ||
            !item.name.startsWith(`${account.name}/locations/`) ||
            typeof item.title !== 'string' || item.title.length > 256) {
          fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE');
        }
        locations.push({
          accountName: account.name,
          accountTitle: String(account.accountName || account.name).slice(0, 256),
          locationName: item.name,
          locationTitle: item.title,
          placeId: typeof item.metadata?.placeId === 'string' &&
            /^[A-Za-z0-9_-]{1,255}$/.test(item.metadata.placeId) ? item.metadata.placeId : null,
          mocked: false,
        });
        if (locations.length > 300) fail('GOOGLE_BUSINESS_TOO_MANY_LOCATIONS', 409);
      }
      pageToken = typeof result.nextPageToken === 'string' ? result.nextPageToken : '';
      if (!pageToken) break;
      if (page === 2) fail('GOOGLE_BUSINESS_TOO_MANY_LOCATIONS', 409);
    }
  }
  return locations;
}

function publicReview(row) {
  if (!row || typeof row.reviewId !== 'string' || !row.reviewId ||
      !row.reviewer || typeof row.reviewer !== 'object') return null;
  const stars = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
  const rating = stars[row.starRating] || null;
  if (!rating) return null;
  const reviewerName = typeof row.reviewer.displayName === 'string'
    ? row.reviewer.displayName.slice(0, 120) : 'Google user';
  const comment = typeof row.comment === 'string' ? row.comment.slice(0, 4000) : '';
  let photoUrl = null;
  try {
    const parsedPhoto = new URL(row.reviewer.profilePhotoUrl);
    if (parsedPhoto.protocol === 'https:' &&
        (parsedPhoto.hostname === 'googleusercontent.com' ||
         parsedPhoto.hostname.endsWith('.googleusercontent.com')) &&
        parsedPhoto.href.length <= 2048) photoUrl = parsedPhoto.href;
  } catch {}
  return {
    id: row.reviewId.slice(0, 255),
    reviewerName,
    profilePhotoUrl: photoUrl,
    rating,
    comment,
    createTime: typeof row.createTime === 'string' ? row.createTime.slice(0, 64) : null,
    updateTime: typeof row.updateTime === 'string' ? row.updateTime.slice(0, 64) : null,
  };
}

export async function listGoogleBusinessReviews({
  accountName, locationName, accessToken, fetchImpl = globalThis.fetch,
} = {}) {
  if (!ACCOUNT_NAME.test(accountName || '') || !LOCATION_NAME.test(locationName || '') ||
      !locationName.startsWith(`${accountName}/locations/`)) {
    fail('GOOGLE_BUSINESS_LOCATION_INVALID', 400);
  }
  const accountId = accountName.slice('accounts/'.length);
  const locationId = locationName.slice(`${accountName}/locations/`.length);
  const url = new URL(
    `https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/reviews`,
  );
  url.searchParams.set('pageSize', '50');
  url.searchParams.set('orderBy', 'updateTime desc');
  const result = await requestJson(url.href, { accessToken, fetchImpl });
  if (!Array.isArray(result.reviews) || result.reviews.length > 50) {
    fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE');
  }
  const seen = new Set();
  const reviews = [];
  for (const row of result.reviews) {
    const review = publicReview(row);
    if (!review || seen.has(review.id)) continue;
    seen.add(review.id);
    reviews.push(review);
  }
  return { reviews, hasMore: typeof result.nextPageToken === 'string' };
}

export async function revokeGoogleBusinessToken(refreshToken, { fetchImpl = globalThis.fetch } = {}) {
  if (typeof refreshToken !== 'string' || !refreshToken || refreshToken.length > 8192) {
    fail('GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE');
  }
  const body = new URLSearchParams({ token: refreshToken });
  const response = await fetchImpl('https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(7000),
  }).catch(() => null);
  return response?.status === 200;
}

export function googleMapsLocationUrl(placeId) {
  if (typeof placeId !== 'string' || !/^[A-Za-z0-9_-]{1,255}$/.test(placeId)) return null;
  return `https://www.google.com/maps/search/?api=1&query_place_id=${encodeURIComponent(placeId)}`;
}

export function googleBusinessErrorResponse(error) {
  const allowed = new Set([
    'GOOGLE_BUSINESS_DISABLED', 'GOOGLE_BUSINESS_PROVIDER_UNAVAILABLE',
    'GOOGLE_BUSINESS_RESPONSE_TOO_LARGE', 'GOOGLE_BUSINESS_TOO_MANY_LOCATIONS',
    'GOOGLE_BUSINESS_LOCATION_INVALID', 'GOOGLE_BUSINESS_REAUTH_REQUIRED',
    'GOOGLE_BUSINESS_SELECTION_EXPIRED', 'GOOGLE_BUSINESS_NOT_CONNECTED',
    'GOOGLE_BUSINESS_CURRENT_POLICIES_REQUIRED', 'GOOGLE_BUSINESS_REJECTED',
    'GOOGLE_BUSINESS_UNAVAILABLE', 'GOOGLE_BUSINESS_ALREADY_CONNECTED',
    'GOOGLE_BUSINESS_SOURCE_LINK_UNAVAILABLE',
  ]);
  const code = allowed.has(error?.code) ? error.code : 'GOOGLE_BUSINESS_UNAVAILABLE';
  const status = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599
    ? error.status : 503;
  return { code, status };
}

export { BUSINESS_SCOPE };
