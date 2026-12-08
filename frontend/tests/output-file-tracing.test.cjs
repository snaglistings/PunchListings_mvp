const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const nextConfigForPhase = require('../next.config.js');

test('Next output tracing excludes private evidence and generated artifacts', () => {
  const config = nextConfigForPhase('phase-development-server');
  const exclusions = config.outputFileTracingExcludes?.['/*'];

  assert.equal(config.outputFileTracingRoot, path.join(__dirname, '../..'));
  assert.ok(exclusions.includes('../private-evidence/**/*'));
  assert.ok(exclusions.includes('../generated-artifacts/**/*'));
  assert.ok(require('node:fs').readFileSync(path.join(__dirname, '../../.replitignore'), 'utf8')
    .split(/\r?\n/).includes('/private-evidence/'));
  assert.ok(require('node:fs').readFileSync(path.join(__dirname, '../../.replitignore'), 'utf8')
    .split(/\r?\n/).includes('/generated-artifacts/'));
});
