---
name: MongoDB npm transitive dependency — sparse-bitfield
description: mongodb 6.x requires sparse-bitfield which npm install doesn't always pull in
---

## Problem
`mongodb@6.x` depends on `@mongodb-js/saslprep` which requires `sparse-bitfield`. npm install may not pull it in automatically, causing `Cannot find module 'sparse-bitfield'` at runtime.

## Fix
Run `npm install sparse-bitfield --legacy-peer-deps` in the frontend directory explicitly, OR add it to package.json as a direct dependency.

## Where it manifests
Any Next.js API route that imports from `mongodb` (via `lib/mongodb.js`) will throw on first request.

**Why:** sparse-bitfield is an optional/peer dep that some npm versions skip. Adding it explicitly to package.json would be more reliable.
