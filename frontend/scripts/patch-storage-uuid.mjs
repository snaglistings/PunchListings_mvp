import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../node_modules', import.meta.url));

async function replaceOnce(path, before, after) {
  const source = await readFile(path, 'utf8');
  if (source.includes(after) && !source.includes(before)) return;
  const first = source.indexOf(before);
  if (first === -1 || source.indexOf(before, first + before.length) !== -1) {
    throw new Error(`Expected exactly one patch target in ${path}`);
  }
  await writeFile(path, source.slice(0, first) + after + source.slice(first + before.length));
}

async function removeUuidDependency(packageName, expectedRange) {
  const path = join(root, packageName, 'package.json');
  const metadata = JSON.parse(await readFile(path, 'utf8'));
  if (metadata.dependencies?.uuid === undefined) return;
  if (metadata.dependencies.uuid !== expectedRange) {
    throw new Error(`Unexpected uuid range in ${packageName}: ${metadata.dependencies.uuid}`);
  }
  delete metadata.dependencies.uuid;
  await writeFile(path, `${JSON.stringify(metadata, null, 2)}\n`);
}

await replaceOnce(
  join(root, 'gaxios/build/src/gaxios.js'),
  'const uuid_1 = require("uuid");',
  'const { randomUUID } = require("node:crypto");',
);
await replaceOnce(
  join(root, 'gaxios/build/src/gaxios.js'),
  '(0, uuid_1.v4)()',
  'randomUUID()',
);
await replaceOnce(
  join(root, 'teeny-request/build/src/index.js'),
  'const uuid = require("uuid");',
  'const { randomUUID } = require("node:crypto");',
);
await replaceOnce(
  join(root, 'teeny-request/build/src/index.js'),
  'uuid.v4()',
  'randomUUID()',
);
await removeUuidDependency('gaxios', '^9.0.1');
await removeUuidDependency('teeny-request', '^9.0.0');
