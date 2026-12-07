import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {validLandingAsset,validLandingMediaId,safeLandingMediaUrl,approvedCloudLandingStorage} from '../lib/landing-media-safety.mjs';
import {parseMediaRange,sliceMediaStream} from '../lib/landing-media-range.js';
const fixture={id:'asset-1',isActive:true,storageKey:'landing-page/asset-1.png',mediaType:'image',mimeType:'image/png',sizeBytes:6};
test('metadata binds asset identity, key, MIME, media type and size',()=>{
  assert.equal(validLandingAsset(fixture),true);
  assert.equal(validLandingAsset({...fixture,storageKey:'landing-page/asset-1-1796644800000.png'}),true);
  for(const patch of [{storageKey:'landing-page/other.png'},{storageKey:'landing-page/asset-1/../other.png'},{storageKey:'landing-page/asset-1.png\n'},{storageKey:'landing-page/asset-1.svg'},{storageKey:'landing-page/asset-1-123.png'},{mimeType:'text/html'},{mediaType:'video'},{sizeBytes:0},{sizeBytes:1.5},{sizeBytes:16*1024*1024},{id:'../asset-1'}])
    assert.equal(validLandingAsset({...fixture,...patch}),false);
  assert.equal(validLandingAsset(fixture,'other'),false);
});
test('landing URL permits only matching local asset and numeric cache version',()=>{
  const base='/api/landing-media/assets/asset-1';
  for(const mediaUrl of [base,base+'?v=1796644800000'])assert.equal(safeLandingMediaUrl({...fixture,mediaUrl}),mediaUrl);
  for(const mediaUrl of ['https://tracker.invalid/file.png','//tracker.invalid/file.png','/api/landing-media/assets/other',base+'?url=https://tracker.invalid',base+'?v=1&x=2',base+'#fragment',base+'\n','/images/file.png','javascript:alert(1)',undefined])assert.equal(safeLandingMediaUrl({...fixture,mediaUrl,url:'https://tracker.invalid'}),null);
});
test('cloud storage requires explicit environment, approval and bucket',()=>{
  const env={APP_ENV:'production',LANDING_MEDIA_LIVE_APPROVED:'true',LANDING_MEDIA_BUCKET_ID:'dedicated'};
  assert.equal(approvedCloudLandingStorage(env),true);
  assert.equal(approvedCloudLandingStorage({...env,APP_ENV:'development'}),true);
  for(const patch of [{APP_ENV:'isolated'},{APP_ENV:'staging'},{APP_ENV:undefined},{LANDING_MEDIA_LIVE_APPROVED:'false'},{LANDING_MEDIA_BUCKET_ID:''},{LANDING_MEDIA_BUCKET_ID:' x'}])assert.equal(approvedCloudLandingStorage({...env,...patch}),false);
});
async function route({record=fixture,actor=null,id=fixture.id,range=null}={}){
  let dbCalls=0,storageCalls=0,downloadCalls=0,authCalls=0;
  const context=vm.createContext({Response,console:{error(){}}});
  const modules={
    'node:stream':{Readable},
    '@/lib/api-helpers':{db:async()=>{dbCalls++;return {collection:()=>({findOne:async(q)=>q.id===record?.id&&(!q.isActive||record.isActive===true)?record:null})};},json:(body,status=200)=>Response.json(body,{status})},
    '@/lib/landing-media-storage':{getLandingMediaStorage:()=>{storageCalls++;return {exists:async()=>({ok:true,value:true}),downloadAsStream:()=>{downloadCalls++;return Readable.from([Buffer.from('abcdef')]);}};}},
    '@/lib/landing-media-shared':{LANDING_MEDIA_COLLECTION:'landing_page_media'},
    '@/lib/jwt':{getUserFromRequest:async()=>{authCalls++;return actor;}},
    '@/lib/landing-media-range':{parseMediaRange,sliceMediaStream},
    '@/lib/landing-media-safety.mjs':{validLandingAsset,validLandingMediaId}
  };
  const source=await readFile(new URL('../app/api/landing-media/assets/[id]/route.js',import.meta.url),'utf8');
  const mod=new vm.SourceTextModule(source,{context});
  await mod.link(spec=>{const exports=modules[spec];assert.ok(exports,spec);return new vm.SyntheticModule(Object.keys(exports),function(){for(const [k,v] of Object.entries(exports))this.setExport(k,v);},{context});});
  await mod.evaluate();
  const response=await mod.namespace.GET({headers:new Headers(range?{range}:{})},{params:Promise.resolve({id})});
  return {response,dbCalls,storageCalls,downloadCalls,authCalls};
}
test('active asset is public with same-origin and no-store response',async()=>{
  const r=await route();
  assert.equal(r.response.status,200);assert.equal(r.authCalls,0);
  assert.equal(r.response.headers.get('content-type'),'image/png');
  assert.equal(r.response.headers.get('cache-control'),'private, no-store');
  assert.equal(r.response.headers.get('cross-origin-resource-policy'),'same-origin');
  assert.equal(await r.response.text(),'abcdef');
});
test('inactive asset denies anonymous and unprivileged roles before storage',async()=>{
  for(const actor of [null,{role:'client'},{role:'pro'},{role:'moderator'}]){
    const r=await route({record:{...fixture,isActive:false},actor});
    assert.equal(r.response.status,404);assert.equal(r.storageCalls,0);
  }
  for(const role of ['admin','subAdmin']){
    const r=await route({record:{...fixture,isActive:false},actor:{role}});
    assert.equal(r.response.status,200);assert.equal(await r.response.text(),'abcdef');
  }
});
test('malformed identities and metadata are denied before storage',async()=>{
  const a=await route({id:'../asset-1'});assert.equal(a.response.status,404);assert.equal(a.dbCalls,0);
  const b=await route({record:{...fixture,mimeType:'text/html'}});assert.equal(b.response.status,404);assert.equal(b.storageCalls,0);
  const c=await route({record:null});assert.equal(c.response.status,404);assert.equal(c.storageCalls,0);
});
test('range remains functional and invalid range never downloads',async()=>{
  const r=await route({range:'bytes=1-3'});assert.equal(r.response.status,206);assert.equal(r.response.headers.get('content-range'),'bytes 1-3/6');assert.equal(await r.response.text(),'bcd');
  const bad=await route({range:'bytes=99-'});assert.equal(bad.response.status,416);assert.equal(bad.downloadCalls,0);
});
