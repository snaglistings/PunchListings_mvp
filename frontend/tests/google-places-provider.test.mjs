import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchPlacesReviews, mockPlacesLookup, normalizePlacesLookup,
  normalizePlacesReviews, placesConfig, searchPlaces, toPlacesErrorResponse,
} from '../lib/google-places-provider.mjs';

const mockEnv = {
  APP_ENV: 'isolated',
  CONFIRM_ISOLATED_STAGING: 'true',
  GOOGLE_PLACES_MODE: 'mock',
  GOOGLE_PLACES_ENABLED: 'false',
  GOOGLE_PLACES_LIVE_APPROVED: 'false',
};
const liveEnv = {
  APP_ENV: 'production',
  NODE_ENV: 'production',
  GOOGLE_PLACES_MODE: 'live',
  GOOGLE_PLACES_ENABLED: 'true',
  GOOGLE_PLACES_LIVE_APPROVED: 'true',
  GOOGLE_PLACES_KEY_RESTRICTIONS_CONFIRMED: 'true',
  GOOGLE_PLACES_BUDGET_BOUND_APPROVED: 'true',
  GOOGLE_PLACES_API_KEY: 'synthetic-provider-key',
};
const forbidden = async () => { throw new Error('external request must not run'); };

test('mock address/business lookup is synthetic, isolated, and never calls a provider', async () => {
  for (const kind of ['address', 'business']) {
    const result = await searchPlaces('fixture query', {
      kind, env: mockEnv, fetchImpl: forbidden,
    });
    assert.equal(result.mocked, true);
    assert.match(result.places[0].id, /^synthetic-/);
    assert.match(result.places[0].address, /not a real business/);
  }
  assert.equal(mockPlacesLookup('Atlanta', { kind: 'address', env: mockEnv }).mocked, true);
  for (const env of [{}, { ...mockEnv, APP_ENV: 'production' }, { ...mockEnv, GOOGLE_PLACES_API_KEY: 'fixture' }]) {
    assert.throws(() => placesConfig(env), (error) => error.code === 'PLACES_DISABLED');
  }
  assert.throws(
    () => placesConfig({ ...mockEnv, GOOGLE_PLACES_EMERGENCY_DISABLED: 'true' }),
    (error) => error.code === 'PLACES_EMERGENCY_DISABLED',
  );
});

test('disabled live configuration and live calls without accounting fail before transport', async () => {
  assert.throws(() => placesConfig({ ...liveEnv, GOOGLE_PLACES_ENABLED: 'false' }),
    (error) => error.code === 'PLACES_DISABLED');
  assert.throws(() => placesConfig({ ...liveEnv, GOOGLE_PLACES_EMERGENCY_DISABLED: 'true' }),
    (error) => error.code === 'PLACES_EMERGENCY_DISABLED');
  await assert.rejects(fetchPlacesReviews('ChIJfixture', {
    env: liveEnv, fetchImpl: forbidden,
  }), (error) => error.code === 'PLACES_USAGE_UNQUALIFIED');
  await assert.rejects(searchPlaces('123 Main St', {
    kind: 'address', env: liveEnv, fetchImpl: forbidden,
  }), (error) => error.code === 'PLACES_USAGE_UNQUALIFIED');
});

test('live provider retry is limited to two pre-reserved attempts and settles usage', async () => {
  let calls = 0;
  let starts = 0;
  const settlements = [];
  const reservationRunner = {
    reserve: async () => ({ id: 'fixture-reservation', maxAttempts: 2 }),
    markStarted: async () => { starts += 1; },
    settle: async (_D, _reservation, options) => { settlements.push(options.status); return true; },
  };
  const result = await fetchPlacesReviews('ChIJfixture', {
    accountId: 'fixture-account',
    env: liveEnv,
    D: { collection: () => ({}) },
    reservationRunner,
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return new Response('', { status: 503 });
      return Response.json({
        id: 'ChIJfixture',
        displayName: { text: 'Synthetic place' },
        googleMapsUri: 'https://maps.google.com/?q=fixture',
        reviews: [],
      });
    },
  });
  assert.equal(calls, 2);
  assert.equal(starts, 2);
  assert.deepEqual(settlements, ['settled']);
  assert.equal(result.reviews.length, 0);

  calls = 0;
  settlements.length = 0;
  await assert.rejects(fetchPlacesReviews('ChIJfixture', {
    accountId: 'fixture-account',
    env: liveEnv,
    D: { collection: () => ({}) },
    reservationRunner,
    fetchImpl: async () => { calls += 1; return new Response('', { status: 503 }); },
  }), (error) => error.code === 'PLACES_UNAVAILABLE');
  assert.equal(calls, 2);
  assert.deepEqual(settlements, ['failed']);
});

test('place IDs and lookup responses are strictly normalized', async () => {
  assert.throws(() => normalizePlacesLookup({ places: [{ id: 'bad/id', displayName: { text: 'x' }, formattedAddress: 'y' }] }),
    (error) => error.code === 'PLACES_INVALID_RESPONSE');
  assert.throws(() => normalizePlacesLookup({ places: Array(11).fill({ id: 'fixture', displayName: { text: 'x' }, formattedAddress: 'y' }) }),
    (error) => error.code === 'PLACES_INVALID_RESPONSE');
  assert.throws(() => mockPlacesLookup('x'.repeat(257), { env: mockEnv }),
    (error) => error.code === 'PLACES_INVALID_QUERY');
  await assert.rejects(fetchPlacesReviews('', { env: mockEnv, fetchImpl: forbidden }),
    (error) => error.code === 'PLACES_INVALID_ID');
});

test('review normalization rejects malformed content and unsafe attribution links', () => {
  const place = {
    id: 'fixture',
    displayName: { text: 'Test Place' },
    googleMapsUri: 'https://maps.google.com/?q=fixture',
    reviews: [{
      authorAttribution: {
        displayName: 'Reviewer',
        photoUri: 'javascript:alert(1)',
        uri: 'https://maps.google.com/contrib/fixture',
      },
      rating: 4,
      text: { text: 'Sample only', languageCode: 'en' },
      relativePublishTimeDescription: 'last week',
    }],
  };
  const normalized = normalizePlacesReviews(place);
  assert.equal(normalized.reviews[0].authorPhotoUrl, '');
  assert.equal(normalized.reviews[0].authorProfileUrl, 'https://maps.google.com/contrib/fixture');
  for (const rating of [0, 6, '5', 4.5]) {
    assert.throws(() => normalizePlacesReviews({
      ...place, reviews: [{ ...place.reviews[0], rating }],
    }), (error) => error.code === 'PLACES_INVALID_RESPONSE');
  }
  assert.equal(toPlacesErrorResponse({ code: 'PLACES_QUOTA_EXHAUSTED' }).status, 429);
  assert.deepEqual(toPlacesErrorResponse(new Error('secret value')).body, {
    error: 'PLACES_UNAVAILABLE', code: 'PLACES_UNAVAILABLE',
  });
});
