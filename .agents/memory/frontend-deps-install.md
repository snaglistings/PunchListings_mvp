---
name: Frontend deps install location
description: npm packages for the Next.js app must land in frontend/package.json, not repo root
---
The Next.js app lives in `frontend/` and start.sh runs `cd frontend && npm install`, so only `frontend/package.json` deps are installed at runtime.

**Why:** The package-management tool installs at the repo root by default; a pdf-lib install landed in root package.json and would have broken fresh deploys with "Can't resolve" errors.

**How to apply:** After any npm package install for the app, verify the dep is in `frontend/package.json` (run `npm install <pkg>` inside `frontend/` if not) and remove stray root entries.
