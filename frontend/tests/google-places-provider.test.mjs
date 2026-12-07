import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {ownedProfile} from '../lib/core-integrity.mjs';
import {placesConfig,fetchPlacesReviews,normalizeReviews,PlacesError,mockPlacesLocation} from '../lib/google-places-provider.mjs';
const live={APP_ENV:'production',GOOGLE_PLACES_MODE:'live',GOOGLE_PLACES_ENABLED:'true',GOOGLE_PLACES_LIVE_APPROVED:'true',GOOGLE_PLACES_KEY_RESTRICTIONS_CONFIRMED:'true',GOOGLE_PLACES_API_KEY:'synthetic-not-a-secret',GOOGLE_PLACES_BUDGET_BOUND_APPROVED:'true',GOOGLE_PLACES_MAX_ATTEMPTS_DAILY:'5',GOOGLE_PLACES_MAX_ATTEMPT_COST_MICROUSD:'100',GOOGLE_PLACES_DAILY_BUDGET_MICROUSD:'500'};
const mock={APP_ENV:'isolated',CONFIRM_ISOLATED_STAGING:'true',GOOGLE_PLACES_MODE:'mock',GOOGLE_PLACES_ENABLED:'false',GOOGLE_PLACES_LIVE_APPROVED:'false'};
const ledger=(allowed=true)=>({collection:()=>({listIndexes:()=>({toArray:async()=>[{name:'places_usage_day_review',key:{day:1}}]}),updateOne:async(query,update)=>({modifiedCount:update.$inc?(allowed?1:0):0})})});
const forbidden=()=>{throw new Error('unexpected network or database write');};
test('disabled and invalid configurations fail before dispatch, even with a key',async()=>{
  for(const env of [{},{GOOGLE_PLACES_API_KEY:live.GOOGLE_PLACES_API_KEY},...[
    {APP_ENV:'development'},{APP_ENV:'staging'},{APP_ENV:'isolated'},
    {GOOGLE_PLACES_ENABLED:'false'},{GOOGLE_PLACES_LIVE_APPROVED:'false'},
    {GOOGLE_PLACES_KEY_RESTRICTIONS_CONFIRMED:'false'},{GOOGLE_PLACES_MODE:'disabled'},
    {GOOGLE_PLACES_API_KEY:''}
  ].map(v=>({...live,...v}))]){
    await assert.rejects(fetchPlacesReviews('test_id',{env,fetchImpl:forbidden}),e=>e.code==='PLACES_DISABLED');
  }
  assert.equal(placesConfig(live).mode,'live');
});
test('mock only works in explicitly confirmed isolated environment, never dispatches',async()=>{
  const result=await fetchPlacesReviews('fixture',{env:mock,fetchImpl:forbidden});
  assert.equal(result.mocked,true);assert.match(result.reviews[0].author_name,/Synthetic/);
  for(const patch of [{APP_ENV:'staging'},{APP_ENV:'production'},{CONFIRM_ISOLATED_STAGING:'false'},{GOOGLE_PLACES_API_KEY:'fixture'}])
    await assert.rejects(fetchPlacesReviews('fixture',{env:{...mock,...patch},fetchImpl:forbidden}),e=>e.code==='PLACES_DISABLED');
});
test('only fixed legacy details endpoint and reviews field, no redirects or retries',async()=>{
  let calls=0;
  const result=await fetchPlacesReviews('fixture',{env:live,D:ledger(),fetchImpl:async(url,options)=>{
    calls++;assert.equal(url.origin,'https://maps.googleapis.com');
    assert.equal(url.pathname,'/maps/api/place/details/json');
    assert.equal(url.searchParams.get('fields'),'reviews');
    assert.equal(url.searchParams.get('place_id'),'fixture');
    assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');assert.ok(options.signal);
    return {ok:true,json:async()=>({status:'OK',result:{reviews:[{author_name:'Fixture',rating:4,text:'Test'}]}})};
  }});
  assert.equal(calls,1);assert.equal(result.mocked,false);assert.equal(result.reviews[0].rating,4);
});
test('invalid IDs and malformed review responses are rejected, not converted to 5 stars',async()=>{
  for(const id of ['', 'https://example.test', {}, 'x'.repeat(513)])
    await assert.rejects(fetchPlacesReviews(id,{env:live,fetchImpl:forbidden}),e=>e.code==='PLACES_INVALID_ID');
  for(const rating of [undefined,0,6,'5',4.5])assert.throws(()=>normalizeReviews([{author_name:'Test',rating}]),PlacesError);
  assert.equal(normalizeReviews([{author_name:'Test',rating:4,profile_photo_url:'javascript:alert(1)'}])[0].profile_photo_url,'');
});
test('transport and provider errors are sanitized and never retried',async()=>{
  for(const handler of [()=>{throw new Error(live.GOOGLE_PLACES_API_KEY);},()=>({ok:false}),()=>({ok:true,json:async()=>({status:'REQUEST_DENIED',error_message:live.GOOGLE_PLACES_API_KEY})})]){
    let calls=0;await assert.rejects(fetchPlacesReviews('fixture',{env:live,D:ledger(),fetchImpl:async()=>{calls++;return handler();}}),e=>e.code==='PLACES_UNAVAILABLE'&&!String(e).includes(live.GOOGLE_PLACES_API_KEY));
    assert.equal(calls,1);
  }
});
async function route(env,authorized=true){
  const path=new URL('../app/api/pros/[id]/google-reviews-import/route.js',import.meta.url);
  const context=vm.createContext({});
  const modules={
    '@/lib/jwt':{getUserFromRequest:async()=>({id:authorized?'owner':'other',role:'pro'})},
    '@/lib/core-integrity.mjs':{ownedProfile},
    '@/lib/api-helpers':{db:async()=>({collection:name=>{assert.equal(name,'pro_profiles');return {find:q=>({limit:()=>({toArray:async()=>[{_id:'profile-doc',id:'p',userId:'owner'}].filter(r=>q.$or?q.$or.some(x=>Object.entries(x).every(([k,v])=>r[k]===v)):Object.entries(q).every(([k,v])=>r[k]===v))})}),findOne:async q=>q._id?.$ne?null:q.userId==='owner'?{_id:'profile-doc',id:'p',userId:'owner'}:null,updateOne:forbidden};}}),json:(body,status=200)=>({body,status})},
    'uuid':{v4:forbidden},
    '@/lib/google-places-provider.mjs':{PlacesError,placesConfig:()=>placesConfig(env),fetchPlacesReviews:(id)=>fetchPlacesReviews(id,{env,fetchImpl:forbidden})}
  };
  const mod=new vm.SourceTextModule(await readFile(path,'utf8'),{context});
  await mod.link(async spec=>{const exports=modules[spec];assert.ok(exports,spec);
    return new vm.SyntheticModule(Object.keys(exports),function(){for(const [key,value] of Object.entries(exports))this.setExport(key,value);},{context});});
  await mod.evaluate();return mod.namespace.POST({json:async()=>({placeId:'fixture'})},{params:{id:'p'}});
}
test('actual route mock preview cannot write reviews or update aggregate ratings',async()=>{
  const res=await route(mock);assert.equal(res.status,200);assert.equal(res.body.mocked,true);assert.equal(res.body.imported,0);
});
test('actual route disabled and unauthorized requests stop before mutation',async()=>{
  const disabled=await route({});assert.equal(disabled.status,503);assert.equal(disabled.body.code,'PLACES_DISABLED');
  const denied=await route(mock,false);assert.equal(denied.status,404);
});

test('offline location fixture is synthetic and rejects live or staging execution',()=>{
  assert.equal(mockPlacesLocation('test',mock).places[0].id,'synthetic-place-001');
  for(const env of [live,{}, {...mock,APP_ENV:'staging'}])assert.throws(()=>mockPlacesLocation('test',env),PlacesError);
  assert.throws(()=>mockPlacesLocation('',mock),e=>e.code==='PLACES_INVALID_QUERY');
});
test('live transport fails closed without successful usage reservation',async()=>{
  for(const [D,code] of [[undefined,'PLACES_USAGE_UNQUALIFIED'],[ledger(false),'PLACES_QUOTA_EXHAUSTED'],[{collection:()=>{throw Error('storage unavailable')}},'PLACES_USAGE_UNQUALIFIED']]){
    let calls=0;
    await assert.rejects(fetchPlacesReviews('fixture',{env:live,D,fetchImpl:async()=>{calls++;}}),e=>e.code===code);
    assert.equal(calls,0);
  }
});
test('actual review import cannot dispatch or persist even with live configuration',async()=>{
  const res=await route(live);
  assert.equal(res.status,503);assert.equal(res.body.code,'PLACES_REVIEW_IMPORT_NOT_QUALIFIED');
});
