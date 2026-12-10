---
name: React Day Picker API alignment
description: The shared calendar component depends on React Day Picker 9 APIs.
---

Keep the shared calendar component and the installed `react-day-picker` package on the same major version. The component uses the v9 class-name and component APIs.

**Why:** The package previously resolved to v8 while the calendar adapter used v9 APIs, causing a production-build import warning and a broken date picker.

**How to apply:** When updating either side, run the production build and a browser test that selects a date and submits it through a form.
