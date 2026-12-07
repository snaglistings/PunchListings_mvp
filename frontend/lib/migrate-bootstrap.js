import { isBuildPhase, legacyMigrationAllowed } from './build-safety.mjs';
/**
 * lib/migrate-bootstrap.js
 *
 * Runtime-only: schedules pending DB migrations on server startup.
 * Called from server instrumentation — Next.js caches modules per-process so
 * the trigger runs exactly once per server instance.
 *
 * We run the migration runner IN-PROCESS rather than POSTing to /api/migrate:
 * that endpoint is admin-only, so an unauthenticated internal self-call would
 * just 403. Legacy migrations can rewrite or delete catalog records. The runner is
 * therefore restricted to the confirmed disposable database, not original or
 * managed runtime data; migration markers alone do not make it safe.
 */
import { db } from '@/lib/api-helpers';
import { runMigrations } from '@/app/api/migrate/route';

let booted = false;

export function bootMigrations() {
  if (isBuildPhase() || booted || !legacyMigrationAllowed(process.env)) return;
  booted = true;

  // Defer slightly so Next.js has finished route registration and the first
  // request (which may be seeding) is not blocked behind the migration run.
  setTimeout(async () => {
    if (isBuildPhase() || !legacyMigrationAllowed(process.env)) return;
    try {
      const D = await db();
      const results = await runMigrations(D);
      const applied = results.filter((x) => x.status === 'applied');
      if (applied.length) {
        console.log('[migrate-bootstrap] applied:', applied.map((a) => a.name).join(', '));
      }
    } catch (err) {
      console.warn('[migrate-bootstrap] failed to run migrations:', err.message);
    }
  }, 800);
}
