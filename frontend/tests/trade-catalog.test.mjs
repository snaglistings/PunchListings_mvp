import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogView,legacyQualifications,validateQualifications,classifyLead,validateMatch,matchesExplicit,validateFilters,matchesLeadFilter,priceRule,qualificationProjection} from '../lib/trade-catalog.mjs';
import {applyIsolatedMigration} from '../lib/trade-migration.mjs';
const trades=[{id:'trade-a',slug:'electrical',creditCost:6,industryId:'industry-a'},{id:'trade-b',slug:'roofing',creditCost:7,industryId:'industry-b'}];
const skills=[{id:'skill-a',slug:'wiring',serviceId:'trade-a',serviceSlug:'electrical'},{id:'skill-b',slug:'roofing',serviceId:'trade-b',serviceSlug:'roofing'},{id:'skill-c',slug:'fixtures',serviceId:'trade-a'}];
const c=catalogView(trades,skills);
test('mixed legacy IDs map without inventing skills or collapsing same-name entities',()=>{
 const p={services:['electrical'],serviceIds:['trade-b'],skillIds:['trade-a','skill-a','skill-b']};
 const before=structuredClone(p);
 assert.deepEqual(legacyQualifications(p,c).qualifications,[{tradeId:'trade-a',skillIds:['skill-a']},{tradeId:'trade-b',skillIds:['skill-b']}]);
 assert.deepEqual(p,before);assert.equal(legacyQualifications({skillIds:['roofing']},c).issues.length,1);
});
test('classification rejects conflicting identifiers and cross-trade skills',()=>{
 assert.throws(()=>classifyLead({serviceId:'trade-a',serviceSlug:'roofing'},c));
 assert.throws(()=>classifyLead({tradeId:'trade-a',requiredSkillIds:['skill-b']},c));
 assert.deepEqual(classifyLead({tradeId:'trade-a',requiredSkillIds:['skill-a']},c),{tradeId:'trade-a',requiredSkillIds:['skill-a'],serviceId:'trade-a',serviceSlug:'electrical'});
 assert.throws(()=>validateQualifications([{tradeId:'trade-a',skillIds:['skill-a','skill-a']}],c));
});
test('explicit matching requires qualified skills, radius and integer authorized cost',()=>{
 const q=validateQualifications([{tradeId:'trade-a',skillIds:['skill-a','skill-c']}],c),a=validateMatch({enabled:true,radiusMiles:10,maxCreditCost:6,selections:[{tradeId:'trade-a',skillIds:['skill-a']}]},q,c);
 const p={taxonomyVersion:1,qualifications:q,autoMatch:a,lat:33.75,lng:-84.39};
 const l={tradeId:'trade-a',requiredSkillIds:['skill-a'],lat:33.75,lng:-84.39};
 assert.equal(matchesExplicit(p,l,6),true);assert.equal(matchesExplicit(p,{...l,requiredSkillIds:['skill-c']},6),false);
 assert.equal(matchesExplicit({...p,taxonomyVersion:undefined},l,6),false);
 assert.equal(matchesExplicit({...p,autoMatch:{...a,selections:[]}},l,6),false);
 assert.equal(matchesExplicit(p,l,7),false);
 assert.throws(()=>validateMatch({...a,selections:[{tradeId:'trade-b',skillIds:['skill-b']}]},q,c));
});
test('lead filters never modify qualifications or matching settings',()=>{
 const p={qualifications:[{tradeId:'trade-a',skillIds:['skill-a']}],autoMatch:{enabled:true}};
 const before=structuredClone(p),f=validateFilters({tradeIds:['trade-b'],skillIds:['skill-b']},c);
 assert.equal(matchesLeadFilter({tradeId:'trade-a',requiredSkillIds:['skill-a']},f),false);
 assert.equal(matchesLeadFilter({tradeId:'trade-b',requiredSkillIds:['skill-b']},f),true);
 assert.deepEqual(p,before);
 assert.deepEqual(qualificationProjection(p.qualifications,c),{services:['electrical'],serviceIds:['trade-a'],skillIds:['skill-a'],industryId:'industry-a'});
});
test('administrator precedence preserves Trade base and ZIP prices; ambiguous rules fail closed',()=>{
 const rules=[{id:'global',serviceSlug:'electrical',creditCost:8,zip:null,active:true},{id:'zip',serviceSlug:'electrical',creditCost:9,zip:'30308',active:true},{id:'skill',tradeId:'trade-a',skillId:'skill-a',creditCost:10,zip:null,active:true}];
 assert.equal(priceRule(trades[0],[],'30308',rules,5).adjustedCost,9);
 assert.equal(priceRule(trades[0],[],'30309',rules,5).adjustedCost,8);
 assert.equal(priceRule(trades[0],['skill-a'],'30308',rules,5).adjustedCost,10);
 assert.equal(priceRule(trades[0],[],null,[],5).adjustedCost,6);
 assert.throws(()=>priceRule(trades[0],[],'30308',[...rules,rules[1]],5));
 assert.throws(()=>priceRule(trades[0],['skill-a','skill-c'],null,[...rules,{id:'other',tradeId:'trade-a',skillId:'skill-c',creditCost:11,zip:null,active:true}],5));
});
test('migration apply fails closed on non-disposable database and unresolved evidence',async()=>{
 const D={databaseName:'production',collection(){throw Error('unexpected write')}};
 await assert.rejects(applyIsolatedMigration(D,{issues:[],profiles:[],leads:[]},{}),/disposable/);
 const name='policy_staging_test';D.databaseName=name;
 await assert.rejects(applyIsolatedMigration(D,{issues:[{}],profiles:[],leads:[]},{CONFIRM_ISOLATED_STAGING:'true',DB_NAME:name,MONGO_URL:'mongodb://127.0.0.1:42491/'+name}),/Resolve/);
});
