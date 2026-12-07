import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedBusinessAssociation,googleReviewsSourceLink} from '../lib/google-business-association.mjs';
const now=Date.UTC(2026,11,7,12);
const context={profileId:'pro_1',userId:'user_1',placeId:'Place_1',now};
const record={...context,source:'google-business-profile-oauth',status:'verified',ownerAuthorizationConfirmed:true,locationName:'locations/123',verifiedAt:now-1000,expiresAt:now+1000};
test('verified association binds professional, owner, place and authorized location',()=>{
  assert.deepEqual(verifiedBusinessAssociation(record,context),{placeId:'Place_1',locationName:'locations/123'});
  for(const key of ['profileId','userId','placeId'])assert.equal(verifiedBusinessAssociation(record,{...context,[key]:'other'}),null);
});
test('unverified, revoked, stale and malformed associations fail closed',()=>{
  for(const patch of [{source:'user-input'},{status:'pending'},{ownerAuthorizationConfirmed:false},{revokedAt:now-1},{verifiedAt:now+1},{expiresAt:now},{expiresAt:now+86400001},{locationName:'https://example.test'},{verifiedAt:'yesterday'}])
    assert.equal(verifiedBusinessAssociation({...record,...patch},context),null);
  assert.equal(verifiedBusinessAssociation(null,context),null);
});
test('source-only presentation returns fixed Google Maps link and no copied content',()=>{
  const output=googleReviewsSourceLink({...record,reviews:['private fixture'],rating:5},context);
  const url=new URL(output.url);
  assert.equal(url.origin,'https://www.google.com');assert.equal(url.pathname,'/maps/search/');
  assert.equal(url.searchParams.get('query_place_id'),'Place_1');
  assert.deepEqual(Object.keys(output).sort(),['label','source','url']);
  assert.equal(googleReviewsSourceLink({...record,status:'pending'},context),null);
});
