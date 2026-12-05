---
name: Turbopack compatibility notes for Punchlistings
description: Known issues when using Next.js Turbopack dev mode vs webpack; fixes applied
---

## Turbopack is used for dev (`next dev --turbopack`)
Webpack still runs for production builds (`next build`). The `webpack()` callback in next.config.js is ignored during Turbopack dev — this is fine since all its dev-mode customizations (watchOptions, devtool) are no longer needed.

## CSS: @import must precede @tailwind
**Problem:** Lightning CSS (Turbopack's CSS parser) strictly enforces CSS spec — `@import` rules must precede all other rules except `@charset` and `@layer`. Tailwind's `@tailwind base/components/utilities` directives expand into ~3600 CSS rules before the @import, making it appear at line ~3613 in compiled output → Lightning CSS rejects it with a parse error → 500 on every page.

**Fix:** In `frontend/app/globals.css`, move ALL `@import` statements before the `@tailwind` directives.

**Why:** This is valid CSS per spec. Webpack's css-loader was lenient about order; Lightning CSS is not.

## CSP style-src-elem: use 'unsafe-inline' without nonce
**Problem:** Turbopack injects `<style>` tags during HMR and initial load that don't go through the nonce shim in `app/layout.js`. The `style-src-elem 'nonce-...'` directive blocked these, causing CSP violations and broken styles.

Additionally, CSP3 spec: `'unsafe-inline'` is silently ignored by browsers when a nonce OR hash is also present in the same source list. So `'nonce-X' 'unsafe-inline'` in style-src-elem = effectively nonce-only.

**Fix:** Change `style-src-elem` to `'self' 'unsafe-inline' https://fonts.googleapis.com` with NO nonce. This allows all `<style>` element content, which Turbopack requires.

**Why:** Style injection is lower risk than script injection. Script security is maintained via nonce in `script-src`. The nonce shim in layout.js can remain for any edge cases.

## webpack() callback warning
If you have a `webpack()` callback in next.config.js while using Turbopack, Next.js warns: "Webpack is configured while Turbopack is not, which may cause problems." Fix by removing the webpack() callback or ensuring any config it sets is also set in the `turbopack` key. In our case, removing the callback was correct since it only set dev-mode options that Turbopack handles natively.
