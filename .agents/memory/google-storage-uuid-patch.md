---
name: Google storage UUID patch
description: Why the Google Cloud Storage dependency tree locally replaces UUID v4 generation.
---

The current Replit Object Storage dependency tree includes `gaxios` and `teeny-request` versions that pin UUID 9, which the security audit flags. Both packages use UUID v4 only to generate multipart boundaries. The frontend post-install script replaces those calls with Node's built-in `crypto.randomUUID()`, removes the unused package dependency metadata, and fails explicitly if upstream code changes unexpectedly. The lockfile must omit those UUID 9 dependencies and their nested package entries; do not add a forced npm override.

**Why:** The pinned parent ranges cannot accept the fixed UUID release, while changing the object-storage provider would alter the existing integration.

**How to apply:** Keep the post-install patch and lockfile in sync when updating the Google storage dependency tree. Re-run a clean `npm ci`, check that `npm ls uuid` contains only the safe root version, and run the isolated media acceptance test.
