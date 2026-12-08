import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const helper = resolve(new URL('../../scripts/staging-groq-environment.sh', import.meta.url).pathname);

function run(env) {
  return spawnSync('bash', ['-c', `source "$1"; punchlistings_select_staging_groq || exit $?; printf 'shared=%s dedicated=%s\\n' "\${GROQ_API_KEY+x}" "$(printenv 'PunchListings-Staging-Groq' >/dev/null && echo x)"`, 'test', helper], {
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
  });
}

test('staging selects dedicated Groq context without retaining the shared key', () => {
  const result = run({
    APP_ENV: 'staging',
    GROQ_API_KEY: 'shared-fixture',
    'PunchListings-Staging-Groq': 'dedicated-fixture',
    GROQ_ENABLED: 'false',
    GROQ_LIVE_APPROVED: 'false',
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), 'shared= dedicated=x');
  assert.equal(result.stderr, '');
});

test('staging startup refuses missing dedicated key or enabled Groq flags', () => {
  for (const env of [
    { APP_ENV: 'staging', GROQ_API_KEY: 'shared-fixture', GROQ_ENABLED: 'false', GROQ_LIVE_APPROVED: 'false' },
    { APP_ENV: 'staging', 'PunchListings-Staging-Groq': 'dedicated-fixture', GROQ_ENABLED: 'true', GROQ_LIVE_APPROVED: 'false' },
    { APP_ENV: 'staging', 'PunchListings-Staging-Groq': 'dedicated-fixture', GROQ_ENABLED: 'false', GROQ_LIVE_APPROVED: 'true' },
  ]) {
    const result = run(env);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stderr, /shared-fixture|dedicated-fixture/);
  }
});

test('non-staging startup does not alter provider configuration', () => {
  const result = run({ APP_ENV: 'development', GROQ_API_KEY: 'shared-fixture' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /shared=x/);
});

test('launcher invokes staging Groq selection before starting services', () => {
  const source = readFileSync(new URL('../../start.sh', import.meta.url), 'utf8');
  assert.ok(source.indexOf('punchlistings_select_staging_groq') < source.indexOf('BACKEND_PID='));
});
