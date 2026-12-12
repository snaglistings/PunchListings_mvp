---
name: Policy disclosure keyboard flow
description: Keyboard focus behavior for expandable policy text, external policy links, and consent controls.
---

When policy text overflows its bounded scroll region, Chromium may make that scrollable content an additional keyboard stop between the disclosure summary and the full-policy link. Browser checks should walk the actual tab sequence and verify the link comes before its checkbox, rather than assuming one Tab always reaches the link.

**Why:** The real signup browser flow showed that focus order can depend on whether the policy text overflows.

**How to apply:** Keep policy disclosure keyboard tests tolerant of the optional scroll-region tab stop while still requiring every link to be reachable before its corresponding consent checkbox.
