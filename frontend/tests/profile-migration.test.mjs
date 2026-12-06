import test from 'node:test';
import assert from 'node:assert/strict';
import {updateMigratedProfile} from '../lib/profile-migration.mjs';
const profile={_id:'db',id:'p',userId:'u',autoMatch:{skills:['old'],services:[],enabled:true},paymentGrants:{a:3},reversalSettlements:{b:{version:1}}};
function fixture({duplicate=false,stale=false}={}){
 const writes=[];
 const D={collection:()=>({findOne:async()=>duplicate?{_id:'other'}:null,updateOne:async(q,u)=>{writes.push({q,u});return {matchedCount:stale?0:1}}})};
 return {D,writes};
}
test('migration rejects protected accounting field and ambiguous profile before any mutation',async()=>{
 const f=fixture();await assert.rejects(updateMigratedProfile(f.D,profile,{paymentGrants:{}}),/Forbidden/);assert.equal(f.writes.length,0);
 const d=fixture({duplicate:true});await assert.rejects(updateMigratedProfile(d.D,profile,{industryId:'industry'}),/Ambiguous/);assert.equal(d.writes.length,0);
});
test('migration uses exact profile and stale predicate, only edits allowed fields',async()=>{
 const f=fixture();await updateMigratedProfile(f.D,profile,{industryId:'industry',skillIds:[]});
 assert.deepEqual(f.writes[0],{q:{_id:'db',id:'p',userId:'u',updatedAt:null},u:{$set:{industryId:'industry',skillIds:[]}}});
 const s=fixture({stale:true});await assert.rejects(updateMigratedProfile(s.D,profile,{industryId:'industry'}),/changed during migration/);
});
test('auto-match migration changes only nested service and legacy skill fields',async()=>{
 const f=fixture();await updateMigratedProfile(f.D,profile,{'autoMatch.services':['old']},{unsetLegacySkills:true});
 assert.deepEqual(f.writes[0].u,{$set:{'autoMatch.services':['old']},$unset:{'autoMatch.skills':1}});
 assert.deepEqual(f.writes[0].q['autoMatch.skills'],['old']);
 assert.deepEqual(f.writes[0].q['autoMatch.services'],[]);
});
