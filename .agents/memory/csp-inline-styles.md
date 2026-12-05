---
name: CSP style-src-attr inline style policy
description: Mixing 'unsafe-inline' with SHA hashes causes unsafe-inline to be silently ignored
---

## Problem
In CSP Level 3, if `style-src-attr` contains ANY hash (sha256-...) or nonce alongside `'unsafe-inline'`, browsers silently ignore `'unsafe-inline'`. Only the listed hashes are allowed. This blocked Radix UI, MapLibre, and animated components from applying inline styles.

## Symptom
Browser console: "Note that 'unsafe-inline' is ignored if either a hash or nonce value is present in the source list"

## Fix
In `frontend/middleware.js`:
- `style-src-attr`: use ONLY `'unsafe-inline'` — remove all SHA hashes
- `style-src-elem`: use the nonce only — do NOT add `'unsafe-inline'` (it would be ignored anyway since nonce is present; the STYLE_NONCE_SHIM in layout.js stamps nonces on dynamically injected style tags)
- `style-src`: keep `'unsafe-inline'` as fallback for older browsers

**Why:** Components like Radix UI generate SSR inline styles that can't be pre-hashed (they depend on runtime values). Allowing them via hash lists is not feasible; `unsafe-inline` alone is the correct approach for style attributes.
