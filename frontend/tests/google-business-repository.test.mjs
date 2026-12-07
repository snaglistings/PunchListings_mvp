import test from 'node:test';
import assert from 'node:assert/strict';
import {persistGoogleBusinessAssociation,revokeGoogleBusinessAssociation} from '../lib/google-business-repository.mjs';
import {loadPublicGoogleBusinessLink} from '../lib/google-business-public-link.mjs';
const env={APP_ENV:'production',GOOGLE_BUSINESS_STORAGE_QUALIFIED:'true',GOOGLE_BUSINESS_OAUTH_LIVE_APPROVED:'true',GOOGLE_BUSINESS_PUBLIC_LINK_APPROVED:'true'};
const actor={_id:'owner-doc',id:'owner-1',role:'pro',email:'owner@example.invalid',status:'active',tokenVersion:2};
const profile={_id:'profile-doc',id:'profile-1',userId:actor.id};
const grant={source:'google-business-profile-api',verified:true,role:'OWNER',placeId:'place-1',locationName:'locations/123'};
const now=()=>1796644800000;
function fixture(){
  const rows={users:[actor],pro_profiles:[profile],google_business_associations:[]};
  const match=(r,q)=>Object.entries(q).every(([k,v])=>r[k]===v);
  return {rows,collection(name){return {listIndexes:()=>({toArray:async()=>[{key:{profileId:1},unique:true}]}),find:q=>({limit:n=>({toArray:async()=>rows[name].filter(r=>match(r,q)).slice(0,n).map(r=>({...r}))})}),insertOne:async r=>{if(rows[name].some(x=>x._id===r._id||x.profileId===r.profileId))throw Error('duplicate');rows[name].push({...r});},updateOne:async(q,u)=>{const r=rows[name].find(x=>match(x,q));if(!r)return {matchedCount:0};Object.assign(r,u.$set);return {matchedCount:1};}};}};
}
const args={actor,profileId:profile.id,placeId:grant.placeId,expectedRevision:null,publicDisplayApproved:true,verifyOwnership:async()=>grant,env,now};
test('durable repository binds trusted provider proof, exact owner/profile and public consent',async()=>{
  const D=fixture();const r=await persistGoogleBusinessAssociation(D,args);
  assert.equal(r.userRecordId,actor._id);assert.equal(r.profileRecordId,profile._id);assert.equal(r.expiresAt,now()+86400000);
  assert.ok(await loadPublicGoogleBusinessLink(D,profile.id,env,now()));
  await assert.rejects(persistGoogleBusinessAssociation(D,args));assert.equal(D.rows.google_business_associations.length,1);
});
test('held, unauthorized and synthetic or manager-only proof cannot persist',async()=>{
  for(const patch of [{env:{...env,GOOGLE_BUSINESS_STORAGE_QUALIFIED:'false'}},{actor:{...actor,id:'other'}},{actor:{...actor,tokenVersion:3}},{verifyOwnership:async()=>({...grant,source:'mock-google'})},{verifyOwnership:async()=>({...grant,role:'MANAGER'})},{verifyOwnership:async()=>({...grant,placeId:'other'})}]){
    const D=fixture();await assert.rejects(persistGoogleBusinessAssociation(D,{...args,...patch}));assert.equal(D.rows.google_business_associations.length,0);
  }
});
test('owner revocation is idempotent and stale callback cannot reverse it',async()=>{
  const D=fixture();const first=await persistGoogleBusinessAssociation(D,args);
  await assert.rejects(revokeGoogleBusinessAssociation(D,{...args,actor:{...actor,id:'other'}}));
  await assert.rejects(persistGoogleBusinessAssociation(D,{...args,expectedRevision:first.revision,verifyOwnership:async()=>{await revokeGoogleBusinessAssociation(D,args);return grant;}}));
  assert.equal(D.rows.google_business_associations[0].status,'revoked');assert.equal(await loadPublicGoogleBusinessLink(D,profile.id,env,now()),null);assert.equal(await revokeGoogleBusinessAssociation(D,args),true);
});
