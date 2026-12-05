import { shouldInitializeRuntime } from './lib/build-safety.mjs';

// Next may evaluate this hook in a build worker or Edge isolate.
// Import Node-only modules only for actual Node server startup.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && shouldInitializeRuntime()) {
    const { bootQueueWorkers } = await import('./lib/queue-bootstrap');
    const { bootMigrations } = await import('./lib/migrate-bootstrap');
    bootQueueWorkers();
    bootMigrations();
    const {bootReferralRecovery}=await import('./lib/referral-recovery.js');
    bootReferralRecovery();
  }
}
