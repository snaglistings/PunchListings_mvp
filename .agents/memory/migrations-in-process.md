---
name: Cold-start migrations run in-process
description: The migrate-bootstrap cold-start hook must run the migration runner in-process, not self-POST to the admin-only /api/migrate endpoint
---

# Migrations bootstrap runs in-process

`lib/migrate-bootstrap.js` `bootMigrations()` is a module side-effect imported from a hot API route (`app/api/leads/route.js`) so it fires once per server process on cold start.

**Rule:** it calls the exported `runMigrations(D)` from `app/api/migrate/route.js` **directly (in-process)**. It must NOT `fetch()`-POST to `/api/migrate`.

**Why:** `/api/migrate` (POST) is admin-only. An unauthenticated internal self-call just returns 403, and the default self-URL base was also the wrong port — so the "runs on next start" behavior never actually worked (the `migrations` collection stayed empty despite the app running). Running the runner in-process needs no auth and no network hop.

**How to apply:**
- Keep `runMigrations(D)` exported and idempotent (each migration guarded by a record in the `migrations` collection); safe to run on every cold start.
- If you ever need to trigger migrations from another internal hook, import and call the runner — don't reach for HTTP against the auth-gated route.
- The admin `POST /api/migrate` still exists for manual runs; it just wraps the same `runMigrations` after the admin check.
