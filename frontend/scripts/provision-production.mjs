#!/usr/bin/env node
/**
 * Guarded, non-destructive production database provisioning CLI.
 * Refuses to execute unless CONFIRM_PRODUCTION_PROVISION=true, exact target
 * identity (punchlistings_prod + least-privilege user), and valid backup
 * acceptance evidence are provided.
 */
import { createRequire } from 'node:module';
import { productionProvisionConfig, provisionProductionDatabase } from '../lib/production-provision.mjs';

const { MongoClient } = createRequire(new URL('../package.json', import.meta.url))('mongodb');

async function main() {
  const config = productionProvisionConfig(process.env);
  const client = new MongoClient(config.uri, { serverSelectionTimeoutMS: 15000 });
  await client.connect();
  try {
    const D = client.db(config.name);
    const result = await provisionProductionDatabase(D, process.env);
    console.log(JSON.stringify({ ok: true, database: config.name, ...result }));
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: err?.message || 'Production provisioning refused' }));
  process.exit(1);
});
