import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assertLiveProviderAllowed,configuredLiveProviderKeys,isLiveProviderAllowed} from '../lib/provider-safety.mjs';

test('live provider operations fail closed in staging even when keys exist',()=>{
 const env={APP_ENV:'staging',GROQ_API_KEY:'fixture-only',GOOGLE_PLACES_API_KEY:'fixture-only'};
 assert.equal(isLiveProviderAllowed(env),false);
 assert.deepEqual(configuredLiveProviderKeys(env),['GROQ_API_KEY','GOOGLE_PLACES_API_KEY']);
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

test('Google Places route checks environment before database and provider access',()=>{
 const route=readFileSync(new URL('../app/api/pros/[id]/google-reviews-import/route.js',import.meta.url),'utf8');
 const guard=route.indexOf('if (!isLiveProviderAllowed())');
 const database=route.indexOf('const D = await db()');
 const provider=route.indexOf('reviews = await fetchGoogleReviews(placeId, apiKey)');
 assert.ok(guard>=0&&guard<database&&database<provider);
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
