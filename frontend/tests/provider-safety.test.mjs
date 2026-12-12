import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assertLiveProviderAllowed,configuredLiveProviderKeys,isLiveProviderAllowed,hasIsolatedStagingGroqConfiguration} from '../lib/provider-safety.mjs';

test('live provider operations fail closed in staging even when keys exist',()=>{
 const env={APP_ENV:'staging',GROQ_API_KEY:'fixture-only',GOOGLE_PLACES_API_KEY:'fixture-only',GOOGLE_OAUTH_CLIENT_SECRET:'fixture-only'};
 assert.equal(isLiveProviderAllowed(env),false);
 assert.deepEqual(configuredLiveProviderKeys(env),['GROQ_API_KEY','GOOGLE_PLACES_API_KEY','GOOGLE_OAUTH_CLIENT_SECRET']);
 assert.throws(()=>assertLiveProviderAllowed('Groq',env),/disabled in this environment/);
 assert.throws(()=>assertLiveProviderAllowed('Google Places',env),/disabled in this environment/);
});

test('provider safety preserves development and production behavior',()=>{
 for(const APP_ENV of ['development','production']){
  const env={APP_ENV};
  assert.equal(isLiveProviderAllowed(env),true);
  assert.doesNotThrow(()=>assertLiveProviderAllowed('provider',env));
 }
});

test('dedicated staging Groq secret is accepted only while Groq stays disabled',()=>{
 for(const secretName of ['PunchListings-Staging-Groq','PunchListings_Staging_Groq']){
  const base={[secretName]:'fixture-only',GROQ_API_KEY:'shared-fixture',APP_ENV:'staging',GROQ_ENABLED:'false',GROQ_LIVE_APPROVED:'false'};
  assert.equal(hasIsolatedStagingGroqConfiguration(base),true);
  assert.equal(isLiveProviderAllowed(base),false);
  assert.throws(()=>assertLiveProviderAllowed('Groq',base),/disabled in this environment/);
  assert.equal(hasIsolatedStagingGroqConfiguration({...base,GROQ_ENABLED:'true'}),false);
  assert.equal(hasIsolatedStagingGroqConfiguration({...base,GROQ_LIVE_APPROVED:'true'}),false);
  assert.equal(hasIsolatedStagingGroqConfiguration({...base,[secretName]:''}),false);
 }
});

test('Google Places routes use the shared guarded adapter and never write native review rows',()=>{
 const route=readFileSync(new URL('../app/api/pros/[id]/google-reviews-import/route.js',import.meta.url),'utf8');
 const guard=route.indexOf('placesConfig()');
 const database=route.indexOf('const D = await db()');
 const provider=route.indexOf('fetchPlacesReviews(body.placeId');
 assert.ok(guard>=0&&guard<database&&database<provider);
 assert.match(route,/google-places-provider\.mjs/);
 assert.doesNotMatch(route,/insertMany|collection\(['"]reviews['"]\)\.insert/);
 assert.doesNotMatch(route,/export async function DELETE/);
 const search=readFileSync(new URL('../app/api/google/places/search/route.js',import.meta.url),'utf8');
 assert.match(search,/searchPlaces/);
 assert.match(search,/getUserFromRequest/);
});

test('Twilio and remote object storage require provider permission before client use',()=>{
 const sms=readFileSync(new URL('../lib/sms.js',import.meta.url),'utf8');
 const smsGuard=sms.indexOf("if (liveRequested) assertLiveProviderAllowed('SMS')");
 const smsClient=sms.indexOf('const client = liveRequested ? getClient() : null');
 assert.ok(smsGuard>=0&&smsGuard<smsClient);

 const media=readFileSync(new URL('../lib/landing-media-storage.js',import.meta.url),'utf8');
 const mediaGuard=media.indexOf("assertLiveProviderAllowed('Landing media storage')");
 const remoteClient=media.indexOf('new Client(');
 assert.ok(mediaGuard>=0&&mediaGuard<remoteClient);
});
