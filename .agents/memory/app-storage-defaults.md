---
name: App Storage default discovery
description: Selecting a new private App Storage bucket reliably in an existing workspace.
---

Do not assume SDK default-bucket discovery is ready immediately after a bucket is created
or selected in an existing project. It can still return an empty bucket name even though
the project configuration contains a valid default bucket.

**Why:** Default discovery failed after bucket creation; explicitly selecting the bucket
with the SDK's `bucketId` option succeeded against the same private bucket.

**How to apply:** Confirm a real list/upload operation. If default discovery fails, use
the bucket identifier from the project's App Storage configuration as a non-secret
environment setting, and restart the app. Do not request storage credentials or make
the bucket public just to serve website media.
