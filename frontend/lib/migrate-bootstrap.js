/**
 * lib/migrate-bootstrap.js
 *
 * Module-side-effect: kicks off the pending DB migrations on cold-start.
 * Imported once from a hot API route — Next.js caches modules per-process so
 * the trigger runs exactly once per server instance.
 *
 * We don't import the migrations array directly to keep the runner out of the
 * cold path; instead we POST to the existing /api/migrate endpoint which is
 * already idempotent (tracked by the `migrations` collection).
 */

let booted = false;

export function bootMigrations() {
  if (booted) return;
  booted = true;

  // Defer slightly so Next.js has finished route registration before we
  // self-invoke the migrate endpoint.
  setTimeout(() => {
    const base = process.env.NEXT_PUBLIC_BACKEND_URL
              || process.env.NEXTAUTH_URL
              || 'http://localhost:3000';
    fetch(`${base}/api/migrate`, { method: 'POST' })
      .then((r) => r.ok ? r.json() : null)
      .then((d) => {
        if (d?.results?.length) {
          // Only log applied (skipped is noisy)
          const applied = d.results.filter((x) => x.status === 'applied');
          if (applied.length) {
            console.log('[migrate-bootstrap] applied:', applied.map((a) => a.name).join(', '));
          }
        }
      })
      .catch((err) => {
        console.warn('[migrate-bootstrap] failed to run migrations:', err.message);
      });
  }, 800);
}
