---
name: Workflow ownership
description: Why app health alone does not resolve repeated Start application failures.
---

The configured workflow must remain alive supervising its own application services. Never report a duplicate start as successful by exiting while an independent launcher still owns the app.

**Why:** Repeated incidents showed healthy HTTP responses from separately started launchers while the managed workflow reported failed or finished. Restarting alone temporarily concealed the lifecycle mismatch; returning success from the duplicate branch made the workflow finish instead of restoring ownership.

**How to apply:** Use the managed workflow for live startup. Verify both its running state and actual API responses. If an existing launcher must be replaced, verify process identity and lock ownership before signalling it, and test that the new launch actually proceeds beyond lock acquisition.

Treat local database availability as a runtime dependency, not just a startup check.

**Why:** A later incident involved MongoDB disappearing after a successful start, leaving pages reachable but login and data APIs failing. An unclean-shutdown record did not establish the cause of the database exit; do not claim that restarting it identifies that cause.

**How to apply:** Verify data-backed routes as well as the page and workflow status. Recovery must preserve the existing data directory, be bounded to avoid endless restart loops, and retain logs for investigating unexpected exits.
