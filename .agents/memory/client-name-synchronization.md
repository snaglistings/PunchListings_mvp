---
name: Client name synchronization
description: Preserve complete client names when a profile name field changes.
---

When a client changes either name field, derive the complete first/last pair from the existing profile view plus the submitted edit, then persist both values to the profile and account display name.

**Why:** A profile may be missing or contain only one name field. Saving only the submitted field can prevent the profile view's legacy account-name fallback from restoring the other part after reload.

**How to apply:** Follow this rule in every route that updates a client's first or last name, including profile creation and edits to partially populated legacy profiles.
