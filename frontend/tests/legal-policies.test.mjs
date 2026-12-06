import test from 'node:test';
import assert from 'node:assert/strict';
import {POLICY_SLUGS,policyView,acceptancePatch,hasCurrentAcceptance,acceptanceStatus,acceptanceEvidenceToPreserve} from '../lib/legal-policies.mjs';
const policies=POLICY_SLUGS.map(s=>policyView(s));
const agreed=Object.fromEntries(policies.map(p=>[p.slug,p.version]));
test('all three exact current versions are required, not truthy consent flags',()=>{
 assert.equal(acceptancePatch({terms:true,privacy:true,guidelines:true},policies),null);
 assert.equal(acceptancePatch({...agreed,guidelines:undefined},policies),null);
 const patch=acceptancePatch(agreed,policies);
 assert.equal(hasCurrentAcceptance(patch,policies),true);
 assert.equal(Object.keys(patch).length,3);
});
test('legacy and seeded acceptance does not count as current evidence',()=>{
 for(const role of ['client','pro','admin','subAdmin','moderator']){
 const user={role,acceptedTos:{at:new Date(),version:'2026-01-01'},acceptedPrivacy:{at:new Date(),version:'2026-01-01'}};
 assert.equal(hasCurrentAcceptance(user,policies),false);
 assert.equal(acceptanceStatus(user,policies).every(p=>!p.accepted),true);
 }
});
test('policy publication changes version and makes old evidence non-current for reporting and signup',()=>{
 const previous=policies[0];
 const next=policyView(previous.slug,{title:previous.title,content:previous.content,revision:'new-publication',updatedAt:new Date()});
 assert.notEqual(previous.version,next.version);
 const current=[next,...policies.slice(1)];
 assert.equal(hasCurrentAcceptance(acceptancePatch(agreed,policies),current),false);
 assert.equal(acceptancePatch(agreed,current),null);
});
test('policy content change and missing acceptance timestamp invalidate consent',()=>{
 const user=acceptancePatch(agreed,policies);
 user.acceptedTos.at=null;
 assert.equal(hasCurrentAcceptance(user,policies),false);
 assert.notEqual(policyView('terms',{title:policies[0].title,content:'Changed content'}).version,policies[0].version);
});
test('legacy acceptance is preserved exactly without being promoted to current consent',()=>{
 const user={acceptedTos:{at:new Date('2026-01-02T03:04:05.678Z'),version:'2026-01-01',note:'legacy evidence'},acceptedPrivacy:{at:'2026-01-03T04:05:06.789Z',version:'old-privacy'},acceptedGuidelines:true};
 const entries=acceptanceEvidenceToPreserve(user);
 assert.equal(entries.length,3);
 assert.deepEqual(entries.map(e=>e.evidence),[user.acceptedTos,user.acceptedPrivacy,user.acceptedGuidelines]);
 assert.deepEqual(entries.map(e=>e.version),['2026-01-01','old-privacy',null]);
 assert.equal(hasCurrentAcceptance(user,policies),false);
 assert.equal(acceptanceEvidenceToPreserve({...user,policyAcceptanceHistory:entries}).length,0);
 assert.deepEqual(acceptanceEvidenceToPreserve({}),[]);
});
