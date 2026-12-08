import test from 'node:test';
import assert from 'node:assert/strict';
import {needsPolicySession, policySessionDecision} from '../lib/policy-boundary.mjs';
import {profilePatch} from '../lib/core-integrity.mjs';

test('legal, login, session status and account recovery remain independently accessible', () => {
  for (const path of ['/api/legal','/api/tos','/api/auth/login','/api/auth/signup','/api/auth/logout','/api/auth/me','/api/auth/forgot-password','/api/auth/reset-password','/api/auth/refresh','/api/auth/session']) {
    assert.equal(needsPolicySession(path, 'POST'), false, path);
  }
});

test('legacy private API families and new endpoints still require authentication', () => {
  for (const path of ['/api/chat/rooms','/api/favorites','/api/moodboard','/api/schedule/slots','/api/credits/history','/api/pro/boost','/api/admin/users','/api/new-private-route']) {
    for (const method of ['GET','POST','PATCH','DELETE']) assert.equal(needsPolicySession(path,method),true,`${method} ${path}`);
  }
  for (const path of ['/api/jobs','/api/leads','/api/reviews','/api/forum/posts','/api/settings','/api/cms']) {
    assert.equal(needsPolicySession(path,'GET'),false,path);
    assert.equal(needsPolicySession(path,'POST'),true,path);
    assert.equal(needsPolicySession(path,'PUT'),true,path);
  }
});

test('public reads and independently authenticated webhook remain reachable', () => {
  for (const path of ['/api/services','/api/landing-media','/api/landing-media/assets/one','/api/pros/one','/api/pro/projects/one/public','/api/zips/lookup']) {
    assert.equal(needsPolicySession(path,'GET'),false,path);
  }
  assert.equal(needsPolicySession('/api/webhook/stripe','POST'),false);
  assert.equal(needsPolicySession('/api/webhook/stripe','GET'),true);
  assert.equal(needsPolicySession('/api/pro/boost/','POST'),true);
});

test('authentication decisions ignore consent status but reject missing sessions and outages', () => {
  assert.equal(policySessionDecision({authenticated:false,required:false}).status,401);
  assert.equal(policySessionDecision({authenticated:true,required:true}),null);
  assert.equal(policySessionDecision({authenticated:true}),null);
  assert.equal(policySessionDecision({authenticated:true,required:false}),null);
  for (const status of [null,{}, {authenticated:null}, {authenticated:'true',required:false}]) {
    assert.equal(policySessionDecision(status).status,503);
  }
  assert.equal(policySessionDecision({authenticated:true,required:true,role:'admin'}),null);
});

test('owner auto-match edits survive the profile allowlist without privilege fields', () => {
  const patch=profilePatch({credits:999,role:'admin',autoMatch:{enabled:true,skills:['plumbing'],radiusMiles:20,maxCreditCost:10,credits:999,role:'admin'}});
  assert.deepEqual(patch,{autoMatch:{enabled:true,services:['plumbing'],radiusMiles:20,maxCreditCost:10}});
  assert.deepEqual(profilePatch({autoMatch:{enabled:'true',services:[{}],radiusMiles:-1}}),{autoMatch:{}});
});

test('offline capability read is exempt, participant operations remain protected',()=>{
 assert.equal(needsPolicySession('/api/shared-documents','POST'),false);
 for(const method of ['GET','PUT','PATCH','DELETE'])assert.equal(needsPolicySession('/api/shared-documents',method),true);
 assert.equal(needsPolicySession('/api/pro/documents/share','POST'),true);
 assert.equal(needsPolicySession('/api/invoices/fixture/accept','POST'),true);
});

test('receipt scheduler exception is exact and preferences still require a user session',()=>{
 const p='/api/internal/payment-receipt-worker';
 assert.equal(needsPolicySession(p,'POST'),false);
 for(const method of ['GET','PATCH','PUT','DELETE'])assert.equal(needsPolicySession(p,method),true);
 assert.equal(needsPolicySession(p+'/other','POST'),true);
 for(const method of ['GET','PATCH'])assert.equal(needsPolicySession('/api/notifications/email-preferences',method),true);
});

test('job-posted worker authenticates independently only for its exact POST',()=>{const p='/api/internal/job-posted-worker';assert.equal(needsPolicySession(p,'POST'),false);for(const m of ['GET','PATCH','DELETE','PUT'])assert.equal(needsPolicySession(p,m),true);assert.equal(needsPolicySession(p+'/other','POST'),true);});

test('canonical trades are public read only; exact dispute worker is independently authenticated',()=>{assert.equal(needsPolicySession('/api/trades','GET'),false);assert.equal(needsPolicySession('/api/trades','POST'),true);assert.equal(needsPolicySession('/api/internal/dispute-email-worker','POST'),false);assert.equal(needsPolicySession('/api/internal/dispute-email-worker','GET'),true);assert.equal(needsPolicySession('/api/internal/dispute-email-worker/extra','POST'),true);});

test('guest verification exception is narrowly enabled and lead worker exact POST only',()=>{for(const p of ['/api/leads','/api/leads/id/verify-email']){assert.equal(needsPolicySession(p,'POST'),true);assert.equal(needsPolicySession(p,'POST',true),false);assert.equal(needsPolicySession(p,'PATCH',true),true);}assert.equal(needsPolicySession('/api/leads/id/verify-phone','POST',true),true);assert.equal(needsPolicySession('/api/internal/lead-email-worker','POST'),false);assert.equal(needsPolicySession('/api/internal/lead-email-worker','GET'),true);});

test('lifecycle worker exception applies to exact independently authenticated POST only',()=>{const p='/api/internal/lifecycle-email-worker';assert.equal(needsPolicySession(p,'POST'),false);for(const m of ['GET','PATCH','PUT','DELETE'])assert.equal(needsPolicySession(p,m),true);assert.equal(needsPolicySession(p+'/other','POST'),true);});

test('account worker exception is exact POST only',()=>{const p='/api/internal/account-email-worker';assert.equal(needsPolicySession(p,'POST'),false);for(const m of ['GET','PATCH','PUT','DELETE'])assert.equal(needsPolicySession(p,m),true);assert.equal(needsPolicySession(p+'/other','POST'),true);});

test('Google login and signup exceptions are exact method-specific capabilities; link and unlink stay private',()=>{
 const allowed=[['POST','/api/auth/google/start'],['POST','/api/auth/google/signup/start'],['GET','/api/auth/google/status'],['GET','/api/auth/google/callback'],['GET','/api/auth/google/signup/callback'],['GET','/api/pros/example/google-business-link']];
 for(const [verb,path] of allowed){assert.equal(needsPolicySession(path,verb),false);for(const wrong of ['POST','GET','PUT','DELETE','PATCH'].filter(m=>m!==verb))assert.equal(needsPolicySession(path,wrong),true);assert.equal(needsPolicySession(path+'/extra',verb),true);}
 for(const path of ['/api/auth/google/link/start','/api/auth/google/link/callback','/api/auth/google/unlink','/api/auth/google/business/start','/api/auth/google/business/callback','/api/auth/google/business/status','/api/pros/example/google-reviews-import'])for(const verb of ['GET','POST','PUT','DELETE'])assert.equal(needsPolicySession(path,verb),true);
});
