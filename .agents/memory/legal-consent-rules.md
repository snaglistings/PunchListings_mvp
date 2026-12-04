---
name: Legal consent rules
description: Product requirements for individual consent, policy publication, and historical evidence.
---

Every account role, including administrators, must individually accept the current Terms of Service, Privacy Policy, and Community Guidelines. Existing accounts are not exempt. Publishing a new version requires renewed acceptance; old policy content and acceptance evidence must remain available.

**Why:** The user explicitly required these rules when recovering the legal-policy implementation. Administrative privileges are not a consent exemption, and a boolean is not evidence of accepting the current text.

**How to apply:** Preserve current-version checks on signup and authenticated business operations, including legacy endpoints and direct backend routes. Do not fabricate historical acceptance or accept on another account's behalf. Keep public legal pages, consent recording, sign-out, and account recovery usable before consent. A temporary policy-service failure must remain retryable rather than permanently locking out or discarding the session.

Stale or unverified consent is not current consent, but it remains historical evidence. An older account's original fields may be its only record: preserve their exact dates, versions, and metadata atomically before replacing them, including during concurrent requests and retries.
