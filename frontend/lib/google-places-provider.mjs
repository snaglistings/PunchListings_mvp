// Central Google Places transport. Review content is returned only in the
// current response and is never persisted by this adapter or its callers.
import { reservePlacesUsage, markPlacesAttemptStarted, settlePlacesUsage } from './google-places-usage.mjs';

export class PlacesError extends Error {
  constructor(code, status = 503) {
    super(code);
    this.name = 'PlacesError';
    this.code = code;
    this.status = status;
  }
}

const fail = (code, status) => { throw new PlacesError(code, status); };
const placeIdPattern = /^[-_A-Za-z0-9]{1,512}$/;
const MAX_REVIEW_TEXT = 5000;
const MAX_RESPONSE_BYTES = 256 * 1024;
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

export function placesConfig(env = process.env) {
  if (env.GOOGLE_PLACES_EMERGENCY_DISABLED === 'true') fail('PLACES_EMERGENCY_DISABLED');
  const mode = env.GOOGLE_PLACES_MODE ?? 'disabled';
  if (mode === 'mock' && env.APP_ENV === 'isolated' &&
      env.CONFIRM_ISOLATED_STAGING === 'true' &&
      env.GOOGLE_PLACES_ENABLED === 'false' &&
      env.GOOGLE_PLACES_LIVE_APPROVED === 'false' &&
      !env.GOOGLE_PLACES_API_KEY) {
    return Object.freeze({ mode: 'mock' });
  }
  if (mode !== 'live' || env.APP_ENV !== 'production' || env.NODE_ENV !== 'production' ||
      env.GOOGLE_PLACES_ENABLED !== 'true' ||
      env.GOOGLE_PLACES_LIVE_APPROVED !== 'true' ||
      env.GOOGLE_PLACES_KEY_RESTRICTIONS_CONFIRMED !== 'true' ||
      typeof env.GOOGLE_PLACES_API_KEY !== 'string' ||
      !env.GOOGLE_PLACES_API_KEY.trim()) {
    fail('PLACES_DISABLED');
  }
  return Object.freeze({ mode: 'live', key: env.GOOGLE_PLACES_API_KEY });
}

export function validatePlaceId(value) {
  if (typeof value !== 'string' || !placeIdPattern.test(value.trim())) fail('PLACES_INVALID_ID', 400);
  return value.trim();
}

function safeHttpsUrl(value, maxLength = 2048) {
  if (typeof value !== 'string' || !value || value.length > maxLength) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

export function normalizePlacesReviews(place) {
  if (!place || !Array.isArray(place.reviews) || place.reviews.length > 5) {
    fail('PLACES_INVALID_RESPONSE', 502);
  }
  const reviews = place.reviews.map((review) => {
    const attribution = review?.authorAttribution;
    const text = review?.text;
    if (!review || !attribution || typeof attribution.displayName !== 'string' ||
        !attribution.displayName.trim() || attribution.displayName.length > 300 ||
        !Number.isInteger(review.rating) || review.rating < 1 || review.rating > 5 ||
        (text != null && (typeof text.text !== 'string' || text.text.length > MAX_REVIEW_TEXT))) {
      fail('PLACES_INVALID_RESPONSE', 502);
    }
    return Object.freeze({
      author: attribution.displayName.trim(),
      authorPhotoUrl: safeHttpsUrl(attribution.photoUri),
      authorProfileUrl: safeHttpsUrl(attribution.uri),
      rating: review.rating,
      text: text?.text ?? '',
      languageCode: typeof text?.languageCode === 'string' ? text.languageCode.slice(0, 24) : '',
      relativePublishTime: typeof review.relativePublishTimeDescription === 'string'
        ? review.relativePublishTimeDescription.slice(0, 100) : '',
      publishTime: typeof review.publishTime === 'string' ? review.publishTime.slice(0, 40) : '',
      googleMapsUri: safeHttpsUrl(review.googleMapsUri) || safeHttpsUrl(place.googleMapsUri),
      flagContentUri: safeHttpsUrl(review.flagContentUri),
    });
  });
  return Object.freeze({
    place: Object.freeze({
      id: typeof place.id === 'string' ? place.id : '',
      name: typeof place.displayName?.text === 'string' ? place.displayName.text.slice(0, 250) : '',
      googleMapsUri: safeHttpsUrl(place.googleMapsUri),
    }),
    reviews,
  });
}

export function normalizePlacesLookup(payload) {
  if (!payload || !Array.isArray(payload.places) || payload.places.length > 10) {
    fail('PLACES_INVALID_RESPONSE', 502);
  }
  return Object.freeze(payload.places.map((place) => {
    if (!place || typeof place.id !== 'string' || !placeIdPattern.test(place.id) ||
        typeof place.displayName?.text !== 'string' ||
        typeof place.formattedAddress !== 'string') fail('PLACES_INVALID_RESPONSE', 502);
    return Object.freeze({
      id: place.id,
      name: place.displayName.text.slice(0, 250),
      address: place.formattedAddress.slice(0, 500),
      googleMapsUri: safeHttpsUrl(place.googleMapsUri),
    });
  }));
}

function normalizeLookupQuery(query) {
  if (typeof query !== 'string' || !query.trim() || query.trim().length > 256 ||
      /[\u0000-\u001f\u007f]/.test(query)) fail('PLACES_INVALID_QUERY', 400);
  return query.trim();
}

async function boundedJson(response) {
  if (!response?.ok || !response.body) fail('PLACES_UNAVAILABLE', 502);
  const reader = response.body.getReader();
  let total = 0;
  const chunks = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) fail('PLACES_INVALID_RESPONSE', 502);
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  try {
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) fail('PLACES_INVALID_RESPONSE', 502);
    return payload;
  } catch {
    fail('PLACES_INVALID_RESPONSE', 502);
  }
}

async function requestWithReservation({
  accountId, env, D, fetchImpl, reservationRunner, path, method = 'GET',
  headers = {}, body, normalize,
}) {
  if (!D || typeof D.collection !== 'function' || typeof fetchImpl !== 'function') {
    fail('PLACES_USAGE_UNQUALIFIED');
  }
  let reservation;
  try {
    reservation = await reservationRunner.reserve(D, accountId, { env });
  } catch (error) {
    if (error instanceof PlacesError) throw error;
    fail(error?.code === 'PLACES_QUOTA_EXHAUSTED' ? 'PLACES_QUOTA_EXHAUSTED' : 'PLACES_USAGE_UNQUALIFIED',
      error?.code === 'PLACES_QUOTA_EXHAUSTED' ? 429 : 503);
  }

  let calls = 0;
  let response;
  let payload;
  let terminal;
  try {
    while (calls < reservation.maxAttempts) {
      await reservationRunner.markStarted(D, reservation);
      calls += 1;
      try {
        response = await fetchImpl(`https://places.googleapis.com/v1/${path}`, {
          method,
          redirect: 'error',
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
            'X-Goog-Api-Key': env.GOOGLE_PLACES_API_KEY,
            ...headers,
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: AbortSignal.timeout(7000),
        });
        if (RETRYABLE_STATUS.has(response?.status) && calls < reservation.maxAttempts) {
          await response.body?.cancel().catch(() => {});
          continue;
        }
        if (!response?.ok) fail('PLACES_UNAVAILABLE', 502);
        payload = await boundedJson(response);
        return normalize(payload);
      } catch (error) {
        if (error instanceof PlacesError && !RETRYABLE_STATUS.has(response?.status)) throw error;
        if (calls >= reservation.maxAttempts) throw error;
      }
    }
    fail('PLACES_UNAVAILABLE', 502);
  } catch (error) {
    terminal = error;
  } finally {
    try {
      const settled = await reservationRunner.settle(D, reservation, {
        status: terminal ? 'failed' : 'settled',
        attemptsStarted: calls,
      });
      if (settled !== true) fail('PLACES_USAGE_UNQUALIFIED');
    } catch {
      // Do not return provider content if budget settlement was not durable.
      fail('PLACES_USAGE_UNQUALIFIED');
    }
  }
  if (terminal) {
    if (terminal instanceof PlacesError) throw terminal;
    fail('PLACES_UNAVAILABLE', 502);
  }
  fail('PLACES_UNAVAILABLE', 502);
}

const liveReservationRunner = Object.freeze({
  reserve: reservePlacesUsage,
  markStarted: markPlacesAttemptStarted,
  settle: settlePlacesUsage,
});

export function mockPlacesLookup(query, { kind = 'business', env = process.env } = {}) {
  if (placesConfig(env).mode !== 'mock') fail('PLACES_LOOKUP_NOT_QUALIFIED');
  const normalized = normalizeLookupQuery(query);
  if (!['address', 'business'].includes(kind)) fail('PLACES_INVALID_QUERY', 400);
  return Object.freeze({
    mocked: true,
    places: [Object.freeze({
      id: `synthetic-${kind}-place-001`,
      name: `Synthetic ${kind} result for ${normalized}`.slice(0, 250),
      address: 'Synthetic test address; not a real business.',
      googleMapsUri: '',
    })],
  });
}

export async function searchPlaces(query, {
  kind = 'business', accountId, env = process.env, fetchImpl = globalThis.fetch,
  D, reservationRunner = liveReservationRunner,
} = {}) {
  const normalized = normalizeLookupQuery(query);
  if (!['address', 'business'].includes(kind)) fail('PLACES_INVALID_QUERY', 400);
  const config = placesConfig(env);
  if (config.mode === 'mock') {
    const mock = mockPlacesLookup(normalized, { kind, env });
    if (!D || !accountId) return mock;
    const places = await requestWithReservation({
      accountId, env, D, reservationRunner,
      path: 'places:searchText',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { textQuery: normalized },
      fetchImpl: async (url) => {
        if (url !== 'https://places.googleapis.com/v1/places:searchText') {
          fail('PLACES_UNAVAILABLE', 502);
        }
        return Response.json({
          places: mock.places.map((place) => ({
            id: place.id,
            displayName: { text: place.name },
            formattedAddress: place.address,
            googleMapsUri: place.googleMapsUri,
          })),
        });
      },
      normalize: normalizePlacesLookup,
    });
    return Object.freeze({ mocked: true, places });
  }
  const textQuery = kind === 'address' ? normalized : normalized;
  const responsePlaces = await requestWithReservation({
    accountId, env, D, fetchImpl, reservationRunner,
    path: 'places:searchText',
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.googleMapsUri' },
    body: { textQuery },
    normalize: (payload) => normalizePlacesLookup({ places: payload.places ?? [] }),
  });
  return Object.freeze({ mocked: false, places: responsePlaces });
}

export async function fetchPlacesReviews(placeId, {
  accountId, env = process.env, fetchImpl = globalThis.fetch, D,
  reservationRunner = liveReservationRunner,
} = {}) {
  const id = validatePlaceId(placeId);
  const config = placesConfig(env);
  if (config.mode === 'mock') {
    const mockPayload = {
      id: `synthetic-${id}`,
      displayName: { text: 'Synthetic fixture business' },
      googleMapsUri: '',
      reviews: [{
        authorAttribution: { displayName: 'Synthetic test reviewer' },
        rating: 4,
        text: { text: 'Synthetic fixture; not a customer review.', languageCode: 'en' },
        relativePublishTimeDescription: 'Synthetic fixture',
      }],
    };
    if (D && accountId) {
      const result = await requestWithReservation({
        accountId, env, D, reservationRunner,
        path: `places/${encodeURIComponent(id)}`,
        fetchImpl: async (url) => {
          if (url !== `https://places.googleapis.com/v1/places/${encodeURIComponent(id)}`) {
            fail('PLACES_UNAVAILABLE', 502);
          }
          return Response.json(mockPayload);
        },
        normalize: normalizePlacesReviews,
      });
      return Object.freeze({ mocked: true, ...result });
    }
    return Object.freeze({
      mocked: true,
      ...normalizePlacesReviews(mockPayload),
    });
  }
  const result = await requestWithReservation({
    accountId, env, D, fetchImpl, reservationRunner,
    path: `places/${encodeURIComponent(id)}`,
    headers: {
      'X-Goog-FieldMask': [
        'id', 'displayName', 'googleMapsUri',
        'reviews.authorAttribution', 'reviews.rating', 'reviews.text',
        'reviews.relativePublishTimeDescription', 'reviews.publishTime',
        'reviews.googleMapsUri', 'reviews.flagContentUri',
      ].join(','),
    },
    normalize: normalizePlacesReviews,
  });
  const placeUrl = result.place.googleMapsUri ||
    `https://www.google.com/maps/search/?api=1&query_place_id=${encodeURIComponent(id)}`;
  return Object.freeze({
    mocked: false,
    ...result,
    place: Object.freeze({ ...result.place, googleMapsUri: placeUrl }),
    reviews: Object.freeze(result.reviews.map((review) => Object.freeze({
      ...review,
      googleMapsUri: review.googleMapsUri || placeUrl,
    }))),
  });
}

export function toPlacesErrorResponse(error) {
  const known = new Set([
    'PLACES_DISABLED', 'PLACES_EMERGENCY_DISABLED', 'PLACES_INVALID_ID',
    'PLACES_INVALID_QUERY', 'PLACES_QUOTA_EXHAUSTED', 'PLACES_USAGE_UNQUALIFIED',
    'PLACES_UNAVAILABLE', 'PLACES_INVALID_RESPONSE',
  ]);
  const code = known.has(error?.code) ? error.code : 'PLACES_UNAVAILABLE';
  const status = code === 'PLACES_INVALID_ID' || code === 'PLACES_INVALID_QUERY' ? 400
    : code === 'PLACES_QUOTA_EXHAUSTED' ? 429
      : code === 'PLACES_DISABLED' || code === 'PLACES_EMERGENCY_DISABLED' ? 503
        : 502;
  return Object.freeze({ status, body: Object.freeze({ error: code, code }) });
}
