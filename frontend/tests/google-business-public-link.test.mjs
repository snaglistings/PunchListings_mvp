import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {googleBusinessLinkEnabled,loadPublicGoogleBusinessLink,safeGoogleBusinessHref} from '../lib/google-business-public-link.mjs';
const env={APP_ENV:'production',GOOGLE_BUSINESS_OAUTH_LIVE_APPROVED:'true',GOOGLE_BUSINESS_PUBLIC_LINK_APPROVED:'true',GOOGLE_BUSINESS_STORAGE_QUALIFIED:'true'};
const now=1796644800000;
const pro={_id:'profile-doc',id:'pro-1',userId:'owner-1'};
const owner={_id:'owner-doc',id:'owner-1',role:'pro',status:'active',tokenVersion:2};
const record={source:'google-business-profile-oauth',status:'verified',profileId:pro.id,userId:owner.id,placeId:'place-1',locationName:'locations/123',ownerAuthorizationConfirmed:true,publicDisplayApproved:true,ownerTokenVersion:2,userRecordId:owner._id,profileRecordId:pro._id,verifiedAt:now-1000,expiresAt:now+1000,revokedAt:null};
function fixture(overrides={}){
  const data={pro_profiles:[pro],users:[owner],google_business_associations:[record],...overrides};
  return {collection(name){assert.ok(Object.hasOwn(data,name));return {find(filter,{projection}){assert.ok(projection);return {limit(n){assert.equal(n,2);return {toArray:async()=>data[name].filter(row=>Object.entries(filter).every(([k,v])=>row[k]===v)).slice(0,n)};}};}};}};
}
test('public link is disabled unless independently approved in production',async()=>{
  for(const patch of [{APP_ENV:'isolated'},{APP_ENV:'staging'},{GOOGLE_BUSINESS_OAUTH_LIVE_APPROVED:'false'},{GOOGLE_BUSINESS_PUBLIC_LINK_APPROVED:'false'},{GOOGLE_BUSINESS_STORAGE_QUALIFIED:'false'}]){
    const disabled={...env,...patch};
    assert.equal(googleBusinessLinkEnabled(disabled),false);
    assert.equal(await loadPublicGoogleBusinessLink({collection:()=>assert.fail('database access')},pro.id,disabled,now),null);
  }
});
test('qualified source link contains no account, review or credential information',async()=>{
  const link=await loadPublicGoogleBusinessLink(fixture(),pro.id,env,now);
  assert.deepEqual(Object.keys(link).sort(),['label','source','url']);
  assert.equal(link.url,'https://www.google.com/maps/search/?api=1&query=Business&query_place_id=place-1');
  assert.equal(safeGoogleBusinessHref(link),link.url);
});
test('duplicate, suspended, revoked, expired, mock or unapproved association is suppressed',async()=>{
  for(const overrides of [{pro_profiles:[pro,pro]},{users:[owner,owner]},{users:[{...owner,status:'suspended'}]},{users:[{...owner,tokenVersion:3}]},{google_business_associations:[record,record]},...[
    {revokedAt:now-1},{expiresAt:now},{source:'mock-google-business-profile-oauth'},{status:'synthetic-verified'},{publicDisplayApproved:false},{ownerTokenVersion:1},{userRecordId:'other'},{profileRecordId:'other'},{userId:'other'},{ownerAuthorizationConfirmed:false}
  ].map(patch=>({google_business_associations:[{...record,...patch}]}))]){
    assert.equal(await loadPublicGoogleBusinessLink(fixture(overrides),pro.id,env,now),null);
  }
});
test('browser rejects modified, redirected or non-Google links',()=>{
  const link={source:'Google Maps',url:'https://www.google.com/maps/search/?api=1&query=Business&query_place_id=place-1'};
  for(const url of [link.url+'&redirect=https://example.invalid',link.url+'#x',link.url.replace('www.google.com','example.invalid'),link.url.replace('https:','http:'),link.url.replace('place-1','../bad')])
    assert.equal(safeGoogleBusinessHref({...link,url}),null);
  assert.equal(safeGoogleBusinessHref({...link,source:'untrusted'}),null);
});
test('actual HTTP route returns no-store null without database access when held',async()=>{
  const context=vm.createContext({Response});
  const modules={'@/lib/jwt':{getSessionUser:()=>assert.fail('auth while held')},'@/lib/google-business-repository.mjs':{googleBusinessStorageApproved:()=>false,revokeGoogleBusinessAssociation:()=>assert.fail('revocation while held')},'@/lib/api-helpers':{db:()=>assert.fail('database access while held')},'@/lib/google-business-public-link.mjs':{googleBusinessLinkEnabled:()=>false,loadPublicGoogleBusinessLink:()=>assert.fail('link load while held')}};
  const source=await readFile(new URL('../app/api/pros/[id]/google-business-link/route.js',import.meta.url),'utf8');
  const mod=new vm.SourceTextModule(source,{context});
  await mod.link(spec=>{const e=modules[spec];assert.ok(e,spec);return new vm.SyntheticModule(Object.keys(e),function(){for(const [k,v] of Object.entries(e))this.setExport(k,v);},{context});});
  await mod.evaluate();
  const r=await mod.namespace.GET({}, {params:Promise.resolve({id:pro.id})});
  assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.deepEqual(await r.json(),{link:null});
  assert.equal((await mod.namespace.DELETE({}, {params:Promise.resolve({id:pro.id})})).status,503);
});
