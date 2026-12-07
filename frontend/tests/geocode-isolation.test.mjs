import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const approved={APP_ENV:'production',NOMINATIM_LIVE_APPROVED:'true'};
async function load(env={}){
  let calls=0;
  const context=vm.createContext({process:{env},AbortSignal,fetch:()=>{calls++;throw Error('unexpected transport');}});
  const source=new vm.SourceTextModule(await readFile(new URL('../lib/geocode.js',import.meta.url),'utf8'),{context});
  const safety=new vm.SourceTextModule(await readFile(new URL('../lib/provider-safety.mjs',import.meta.url),'utf8'),{context});
  const zip=new vm.SyntheticModule(['ZIPS','ATLANTA_CENTER'],function(){this.setExport('ZIPS',{'30301':{lat:33.7,lng:-84.4}});this.setExport('ATLANTA_CENTER',{lat:33.75,lng:-84.39});},{context});
  await source.link(spec=>spec==='@/lib/zips'?zip:safety);await source.evaluate();
  return {api:source.namespace,calls:()=>calls};
}
test('geocoding denies default, development, isolated, staging and unapproved production',async()=>{
  for(const env of [{},{APP_ENV:'development'}, {...approved,APP_ENV:'isolated'},{...approved,APP_ENV:'staging'},{APP_ENV:'production'}]){
    const {api,calls}=await load(env);assert.equal(await api.geocodeAddress('synthetic address'),null);assert.equal(calls(),0);
  }
});
test('offline ZIP fallback remains available without address disclosure',async()=>{
  const {api,calls}=await load({APP_ENV:'isolated'});const r=await api.bestEffortGeocode({address:'synthetic address',zip:'30301'});
  assert.equal(r.lat,33.7);assert.equal(r.lng,-84.4);assert.equal(calls(),0);
});
test('approved transport is injectable and bounded; invalid coordinates rejected',async()=>{
  const {api,calls}=await load(approved);let mocked=0;
  const fetchImpl=async(url,options)=>{mocked++;assert.match(url,/^https:\/\/nominatim\.openstreetmap\.org\/search\?/);assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');return {ok:true,json:async()=>[{lat:'999',lon:'0'}]};};
  assert.equal(await api.geocodeAddress('synthetic address',{env:approved,fetchImpl}),null);assert.equal(mocked,1);assert.equal(calls(),0);
});
