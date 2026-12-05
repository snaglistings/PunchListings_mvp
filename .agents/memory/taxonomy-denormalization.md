---
name: Taxonomy denormalization invariants
description: How Industry→Service→Skill references are denormalized across Mongo collections, and the mutation rules that keep them consistent (standalone Mongo = no transactions)
---

# Industry → Service → Skill denormalization

The taxonomy is normalized into `industries` / `services` / `skills`, but references are **denormalized both by id and by slug** across several collections. Because Mongo here is standalone (no transactions), every mutation path must keep these copies in lock-step by hand.

Where the same fact is stored more than once:
- `skills`: `serviceId` + `serviceSlug`, `industryId` + `industrySlug`.
- `pro_profiles`: `services[]` (array of **service slugs**), `serviceIds[]`, `industryId`, `skillIds[]`.
- `leads`: `serviceSlug`.
- `pro_skills` join: `skillId`.

## Rules that must hold on every write

1. **Renaming a slug must cascade to every slug-based copy.** Ids are stable, slugs are not.
   - Industry slug change → update `services.industrySlug` and `skills.industrySlug`.
   - Service slug change → update `skills.serviceSlug`, `pro_profiles.services[]` (positional `arrayFilters`), and `leads.serviceSlug`. Also enforce slug uniqueness first.
   - **Why:** a rename that skips a copy silently orphans skills/pros/leads from filters, search, and joins.

2. **Hard-deleting a node must scrub every denormalized id reference**, not just the row + join table.
   - Hard-deleting a skill → delete `skills` row, delete `pro_skills`, **and `$pull` the id from `pro_profiles.skillIds`**.
   - **Why:** leaving the id in `skillIds[]` yields dangling references to a skill that no longer exists. Soft-delete (active=false) does NOT need scrubbing — the row still exists.

3. **Slug-keyed `$setOnInsert` upserts: destructure `id` out before spreading the rest.**
   - `industries-data.js` rows are slug-only (no `id`), ids are generated on upsert. If you write `$setOnInsert = { id: onInsert.id || uuidv4(), ...onInsert }`, a row with no id spreads `{id: undefined}` over the generated uuid → docs persist with `id: null`, breaking PATCH/DELETE-by-id.
   - Correct: `const { id: providedId, ...rest } = onInsert || {}; $setOnInsert = { id: providedId || uuidv4(), createdAt: now, ...rest }`.
   - **Why:** seed passes rows *with* ids so it looked fine; only CSV import (no id) triggered the bug.

**How to apply:** any new admin mutation, import, or migration that touches taxonomy must audit all four collections above. When in doubt, prefer id-based joins (stable) and treat slug copies as a cache that every rename must invalidate.
