import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { buildEnvironment } from '../lib/build-safety.mjs';

const require = createRequire(import.meta.url);
const result = spawnSync(process.execPath, [require.resolve('next/dist/bin/next'), 'build', ...process.argv.slice(2)], {
  env: buildEnvironment(),
  stdio: 'inherit',
});
if (result.error) {
  console.error(result.error.message);
  process.exitCode = 1;
} else {
  process.exitCode = result.status ?? 1;
}
