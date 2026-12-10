---
name: Next 16 bundler compatibility
description: Why the project explicitly selects Webpack after upgrading to Next 16
---

Next 16 defaults to Turbopack. Keep development and production builds on Webpack until the app's Turbopack path is separately qualified; Next's dev-server default failed isolated startup readiness while Webpack passed.

**Why:** The app's production config already customizes Webpack, and its isolated runtime checks are used to qualify behavior changes.

**How to apply:** When revisiting the Next bundler, test the full isolated HTTP and media runner before removing explicit Webpack selection.
