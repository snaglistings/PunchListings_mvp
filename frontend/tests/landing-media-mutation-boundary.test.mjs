import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {validLandingAsset,validLandingMediaId} from '../lib/landing-media-safety.mjs';
const sample={_id:'doc',id:'asset',storageKey:'landing-page/asset.png',mediaType:'image',mimeType:'image/png',sizeBytes:6,isActive:true,updatedAt:new Date('2026-12-07T00:00:00Z')};
async function fixture({patch={},actor={id:'a',role:'admin'},duplicate=false,shared=false,stale=false,removeOk=true,throwAfterClaim=false}={}){
 const item={...sample,...patch},calls=[],writes=[];
 const C={
  findOne:async q=>{if(q._id?.$ne)return q.id&&duplicate||q.storageKey&&shared?{_id:'other'}:null;return {...item};},
  updateOne:async(q,u)=>{writes.push({q,u});if(stale)return {matchedCount:0};Object.assign(item,u.$set);return {matchedCount:1};},
  deleteOne:async q=>{writes.push({q,delete:true});return {deletedCount:1};}
 };
 const D={collection:name=>name==='landing_page_media'?C:{updateOne:async()=>{calls.push('settings');return {matchedCount:1};}}};
 const deps={'@/lib/api-helpers':{db:async()=>D,json:(b,status=200)=>Response.json(b,{status})},'@/lib/rbac':{requireAdminOrSubAdmin:async()=>actor},'@/lib/landing-media-storage':{getLandingMediaStorage:()=>({delete:async(key)=>{calls.push(key);if(throwAfterClaim)throw Error('unknown outcome');return {ok:removeOk};}})},'@/lib/landing-media-shared':{LANDING_MEDIA_COLLECTION:'landing_page_media'},'@/lib/landing-media-safety.mjs':{validLandingAsset,validLandingMediaId}};
 const context=vm.createContext({Response,Date,console:{error(){}}});
 const mod=new vm.SourceTextModule(await readFile(new URL('../app/api/admin/landing-media/[id]/route.js',import.meta.url),'utf8'),{context});
 await mod.link(spec=>{const e=deps[spec];assert.ok(e,spec);return new vm.SyntheticModule(Object.keys(e),function(){for(const [k,v] of Object.entries(e))this.setExport(k,v);},{context});});
 await mod.evaluate();
 const invoke=()=>mod.namespace.DELETE(new Request('https://example.invalid'),{params:{id:'asset'}});
 return {invoke,calls,writes,item};
}
test('media removal denies foreign object key, duplicate metadata, shared object and competing claims before storage',async()=>{
 for(const opts of [{patch:{storageKey:'landing-page/other.png'}},{duplicate:true},{shared:true},{patch:{replacePending:{storageKey:'pending'}}},{patch:{deletePending:new Date()}},{stale:true},{actor:null}]){
  const F=await fixture(opts);const r=await F.invoke();
  assert.ok([403,409].includes(r.status),String(r.status));assert.equal(F.calls.length,0);assert.equal(F.writes.filter(x=>x.delete).length,0);
 }
});
test('successful removal claims exact document and key before deleting only that object',async()=>{
 const F=await fixture();assert.equal((await F.invoke()).status,200);
 assert.equal(F.writes[0].q._id,'doc');assert.equal(F.writes[0].q.storageKey,sample.storageKey);
 assert.equal(F.writes[0].q.replacePending,null);assert.equal(F.item.isActive,false);
 assert.equal(F.calls[0],sample.storageKey);assert.equal(F.writes[1].delete,true);
 assert.equal(F.writes[1].q.deletePending,F.item.deletePending);
});
test('failed or ambiguous object removal retains inactive metadata and claim',async()=>{
 for(const opts of [{removeOk:false},{throwAfterClaim:true}]){
  const F=await fixture(opts);assert.ok([500,502].includes((await F.invoke()).status));
  assert.equal(F.item.isActive,false);assert.ok(F.item.deletePending instanceof Date);
  assert.equal(F.writes.filter(x=>x.delete).length,0);assert.deepEqual(F.calls,[sample.storageKey]);
 }
});
