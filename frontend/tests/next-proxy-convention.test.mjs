import test from 'node:test';
import assert from 'node:assert/strict';
import {access, readFile} from 'node:fs/promises';

const proxyFile = new URL('../proxy.js', import.meta.url);
const legacyMiddlewareFile = new URL('../middleware.js', import.meta.url);

test('Next 16 uses proxy.js and retains request matchers and security headers', async () => {
  const source = await readFile(proxyFile, 'utf8');

  assert.match(source, /export\s+async\s+function\s+proxy\s*\(request\)/);
  assert.match(source, /export\s+const\s+config\s*=/);
  assert.ok(source.includes('handlePolicyApiRequest({'), 'API requests must keep the shared session boundary');
  assert.match(
    source,
    /\?\s*'http:\/\/127\.0\.0\.1:5001'\s*:\s*'http:\/\/127\.0\.0\.1:5000'/,
    'session probes must use an explicitly selected loopback origin',
  );
  assert.ok(source.includes('      sessionOrigin,'), 'the fixed loopback origin must reach the session probe');
  assert.ok(source.includes('requestHeaders.set(\'x-nonce\', nonce)'), 'the nonce must reach app routes');
  assert.ok(source.includes('requestHeaders.set(\'content-security-policy\', csp)'));
  assert.ok(source.includes('"frame-ancestors *"'), 'the preview must remain frameable');
  assert.ok(source.includes("'/api/:path*'"), 'API requests must keep the authentication matcher');
  assert.ok(
    source.includes("source: '/((?!api|_next/static|_next/image|favicon.ico).*)'"),
    'HTML matcher must continue excluding APIs and static assets',
  );
  assert.ok(source.includes("key: 'next-router-prefetch'"));
  assert.ok(source.includes("key: 'purpose', value: 'prefetch'"));

  for (const header of [
    'Content-Security-Policy',
    'X-Content-Type-Options',
    'Referrer-Policy',
    'Permissions-Policy',
    'Strict-Transport-Security',
    'X-Frame-Options',
  ]) {
    assert.ok(source.includes(header), `${header} must remain configured in the proxy`);
  }

  await assert.rejects(access(legacyMiddlewareFile), {code: 'ENOENT'});
});
