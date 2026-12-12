---
name: Canonical Google callback origins
description: Prevent false origin rejection when Next.js route handlers run behind the workspace proxy.
---

In the proxied production Next.js runtime, a route handler's `req.url` can use an internal `localhost` host that differs from the browser-visible app origin. Derive the canonical same-origin value from the trusted forwarded host/protocol and request host rather than trusting `req.url` alone. For same-origin browser GETs that omit `Origin`, require the browser's same-origin fetch metadata together with the canonical request origin.

**Why:** OAuth callbacks and protected same-origin Business Profile reads failed in the isolated browser because the framework's internal URL did not match the browser's host. Relaxing origin checks would hide the proxy mismatch and weaken CSRF protection.

**How to apply:** Use the shared canonical-origin helper for Google start/callback and protected Business Profile handlers, and verify both callback and same-origin GET behavior through the actual proxied runtime. Do not accept arbitrary forwarded host values outside the trusted workspace proxy.
