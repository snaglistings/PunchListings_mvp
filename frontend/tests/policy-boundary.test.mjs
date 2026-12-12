import test from 'node:test';
import assert from 'node:assert/strict';
import {needsPolicySession, policySessionDecision, handlePolicyApiRequest} from '../lib/policy-boundary.mjs';
import {profilePatch} from '../lib/core-integrity.mjs';

test('legal, login, session status and account recovery remain independently accessible', () => {
  for (const path of ['/api/legal','/api/tos','/api/auth/login','/api/auth/signup','/api/auth/logout','/api/auth/me','/api/auth/forgot-password','/api/auth/reset-password','/api/auth/refresh','/api/auth/session']) {
    assert.equal(needsPolicySession(path, 'POST'), false, path);
  }
});

test('only login and registration Google OAuth entry points are public', () => {
  for (const [path, method] of [
    ['/api/auth/google/status', 'GET'],
    ['/api/auth/google/start', 'POST'],
    ['/api/auth/google/callback', 'GET'],
    ['/api/auth/google/signup/start', 'POST'],
    ['/api/auth/google/signup/callback', 'GET'],
  ]) assert.equal(needsPolicySession(path, method), false, `${method} ${path}`);
  for (const [path, method] of [
    ['/api/auth/google/start', 'GET'],
    ['/api/auth/google/callback', 'POST'],
    ['/api/auth/google/signup/start', 'GET'],
    ['/api/auth/google/link/start', 'POST'],
    ['/api/auth/google/link/callback', 'GET'],
    ['/api/auth/google/unlink', 'POST'],
    ['/api/auth/google/unknown', 'GET'],
  ]) assert.equal(needsPolicySession(path, method), true, `${method} ${path}`);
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

test('public reads and independently authenticated callbacks bypass session failures', async () => {
  const cases = [
    {path: '/api/services', method: 'GET'},
    {path: '/api/landing-media/assets/one', method: 'GET'},
    {path: '/api/credits/packages', method: 'GET'},
    {path: '/api/webhook/stripe', method: 'POST'},
    {path: '/api/internal/payment-receipt-worker', method: 'POST'},
  ];

  for (const {path, method} of cases) {
    let sessionFetchCalls = 0;
    let continuationCalls = 0;
    let failureResponseCalls = 0;
    const continuation = {kind: 'next', path, method};
    const response = await handlePolicyApiRequest({
      request: {
        nextUrl: {pathname: path},
        method,
        headers: new Headers({cookie: 'session=fixture'}),
      },
      fetchImpl: async () => {
        sessionFetchCalls += 1;
        throw new Error('session service unavailable');
      },
      sessionOrigin: 'http://127.0.0.1:5000',
      jsonResponse: (body, options) => {
        failureResponseCalls += 1;
        return {kind: 'json', body, options};
      },
      nextResponse: () => {
        continuationCalls += 1;
        return continuation;
      },
    });

    assert.equal(response, continuation, `${method} ${path} must continue to its handler`);
    assert.equal(sessionFetchCalls, 0, `${method} ${path} must not probe session status`);
    assert.equal(continuationCalls, 1, `${method} ${path} must reach the handler`);
    assert.equal(failureResponseCalls, 0, `${method} ${path} must not be replaced by a session failure`);
  }
});

test('authentication decisions ignore consent status but reject missing sessions and outages', () => {
  assert.equal(policySessionDecision({authenticated:false,required:false}).status,401);
  assert.equal(policySessionDecision({authenticated:true,required:true}),null);
  assert.equal(policySessionDecision({authenticated:true}),null);
  assert.equal(policySessionDecision({authenticated:true,required:false}),null);
  for (const status of [null,{}, {authenticated:null}, {authenticated:'true',required:false}]) {
    assert.equal(policySessionDecision(status).status,503);
  }
  assert.equal(policySessionDecision(null, 'SESSION_PROBE_TIMEOUT').cause, 'SESSION_PROBE_TIMEOUT');
  assert.equal(policySessionDecision(null, 'SESSION_LOOKUP_FAILED').cause, 'SESSION_LOOKUP_FAILED');
  assert.equal(policySessionDecision(null, 'untrusted-detail').cause, 'SESSION_STATUS_INVALID_PAYLOAD');
  assert.equal(policySessionDecision({authenticated:true,required:true,role:'admin'}),null);
});

test('proxy blocks private APIs on timeout, network, HTTP, and malformed payloads', async () => {
  const next = {kind: 'next'};
  const request = {
    nextUrl: {pathname: '/api/admin/records'},
    method: 'GET',
    headers: new Headers({cookie: 'session=fixture', authorization: 'Bearer fixture'}),
  };
  const run = (fetchImpl) => handlePolicyApiRequest({
    request,
    fetchImpl,
    sessionOrigin: 'http://127.0.0.1:5000',
    jsonResponse: (body, options) => ({kind: 'json', body, options}),
    nextResponse: () => next,
  });
  const response = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });

  const timeout = await run(async () => {
    const error = new Error('internal timeout detail');
    error.name = 'TimeoutError';
    throw error;
  });
  assert.deepEqual(timeout, {
    kind: 'json',
    body: {
      code: 'SESSION_STATUS_UNAVAILABLE',
      cause: 'SESSION_PROBE_TIMEOUT',
      error: 'Session status temporarily unavailable. Please retry.',
    },
    options: {status: 503, headers: {'Cache-Control': 'no-store'}},
  });

  const networkFailure = await run(async () => {
    throw new Error('internal network detail');
  });
  assert.deepEqual(networkFailure, {
    kind: 'json',
    body: {
      code: 'SESSION_STATUS_UNAVAILABLE',
      cause: 'SESSION_PROBE_NETWORK_FAILURE',
      error: 'Session status temporarily unavailable. Please retry.',
    },
    options: {status: 503, headers: {'Cache-Control': 'no-store'}},
  });

  const endpointFailure = await run(async () => response(503, {cause: 'SESSION_LOOKUP_FAILED'}));
  assert.deepEqual(endpointFailure, {
    kind: 'json',
    body: {
      code: 'SESSION_STATUS_UNAVAILABLE',
      cause: 'SESSION_LOOKUP_FAILED',
      error: 'Session status temporarily unavailable. Please retry.',
    },
    options: {status: 503, headers: {'Cache-Control': 'no-store'}},
  });

  const emptyEndpointFailure = await run(async () => ({
    ok: false,
    status: 503,
    json: async () => {
      throw new SyntaxError('internal response detail');
    },
  }));
  assert.equal(emptyEndpointFailure.options.status, 503);
  assert.equal(emptyEndpointFailure.body.cause, 'SESSION_ENDPOINT_HTTP_503');

  const unknownEndpointCause = await run(async () => response(503, {cause: 'database password leaked'}));
  assert.equal(unknownEndpointCause.options.status, 503);
  assert.equal(unknownEndpointCause.body.cause, 'SESSION_STATUS_INVALID_PAYLOAD');
  assert.doesNotMatch(JSON.stringify(unknownEndpointCause), /database password leaked/);

  const malformedPayload = await run(async () => response(200, {authenticated: 'false'}));
  assert.deepEqual(malformedPayload, {
    kind: 'json',
    body: {
      code: 'SESSION_STATUS_UNAVAILABLE',
      cause: 'SESSION_STATUS_INVALID_PAYLOAD',
      error: 'Session status temporarily unavailable. Please retry.',
    },
    options: {status: 503, headers: {'Cache-Control': 'no-store'}},
  });

  const malformedJson = await run(async () => ({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError('internal response detail');
    },
  }));
  assert.equal(malformedJson.options.status, 503);
  assert.equal(malformedJson.body.cause, 'SESSION_STATUS_INVALID_JSON');
});

test('proxy session probe distinguishes unauthenticated from authenticated sessions', async () => {
  const next = {kind: 'next'};
  const request = {
    nextUrl: {pathname: '/api/private/action'},
    method: 'POST',
    headers: new Headers(),
  };
  const run = (authenticated) => handlePolicyApiRequest({
    request,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({authenticated}),
    }),
    sessionOrigin: 'http://127.0.0.1:5000',
    jsonResponse: (body, options) => ({kind: 'json', body, options}),
    nextResponse: () => next,
  });

  assert.deepEqual(await run(false), {
    kind: 'json',
    body: {
      code: 'AUTHENTICATION_REQUIRED',
      error: 'Sign in to continue.',
    },
    options: {status: 401, headers: {'Cache-Control': 'no-store'}},
  });
  assert.equal(await run(true), next);
});

test('proxy forwards session credentials unchanged to the fixed uncached loopback probe', async () => {
  const cookie = 'session=fixture%3Dvalue; preference=dark';
  const authorization = 'Bearer fixture-token';
  let probe;
  const response = await handlePolicyApiRequest({
    request: {
      nextUrl: {pathname: '/api/private/action'},
      method: 'GET',
      headers: new Headers({cookie, authorization}),
    },
    fetchImpl: async (url, options) => {
      probe = {url, options};
      return {
        ok: true,
        status: 200,
        json: async () => ({authenticated: true}),
      };
    },
    sessionOrigin: 'http://127.0.0.1:5000',
    jsonResponse: (body, options) => ({kind: 'json', body, options}),
    nextResponse: () => ({kind: 'next'}),
  });

  assert.deepEqual(response, {kind: 'next'});
  assert.equal(probe.url, 'http://127.0.0.1:5000/api/auth/session');
  assert.deepEqual(probe.options.headers, {cookie, authorization});
  assert.equal(probe.options.cache, 'no-store');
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
