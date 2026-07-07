/**
 * lib/migrate-bootstrap.js
 *
 * Module-side-effect: kicks off the pending DB migrations on cold-start.
 * Imported once from a hot API route — Next.js caches modules per-process so
 * the trigger runs exactly once per server instance.
 *
 * We run the migration runner IN-PROCESS rather than POSTing to /api/migrate:
 * that endpoint is admin-only, so an unauthenticated internal self-call would
 * just 403. The runner is idempotent (tracked by the `migrations` collection),
 * so running it on every cold start is safe.
 */
import { db } from '@/lib/api-helpers';
import { runMigrations } from '@/app/api/migrate/route';

let booted = false;

export function bootMigrations() {
  if (booted) return;
  booted = true;

  // Defer slightly so Next.js has finished route registration and the first
  // request (which may be seeding) is not blocked behind the migration run.
  setTimeout(async () => {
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
