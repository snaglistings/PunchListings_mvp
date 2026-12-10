---
name: MongoDB SASL-prep dependency
description: Keep sparse-bitfield explicit across MongoDB driver upgrades
---

## Rule
Keep `sparse-bitfield` as a direct frontend dependency alongside the qualified MongoDB driver. The MongoDB 7.8 SASL-preparation dependency path still needs it.

**Why:** npm may omit this optional/transitive package, causing the first Mongo-backed route to fail at runtime.

**How to apply:** When changing MongoDB versions or regenerating the lockfile, confirm `sparse-bitfield` remains explicit and verify the dependency tree with a clean isolated install.
