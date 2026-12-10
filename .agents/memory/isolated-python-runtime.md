---
name: Isolated Python runtime
description: Python invocation and offline dependency-cache behavior for sanitized isolated test runners.
---

When a test runner uses `env -i`, launch the project-local Python interpreter directly with `-m uvicorn`. The generated `.pythonlibs/bin/uvicorn` wrapper can resolve a different Nix Python and fail to import the project's installed packages when inherited Python environment variables are absent. For offline `uv run`, set `UV_CACHE_DIR` to the existing local uv cache location rather than relying on the runner user's default cache.

**Why:** Isolated runner attempts showed that the wrapper and the default offline cache lookup do not use the already-installed project dependencies in this environment.

**How to apply:** Keep the subprocess environment allowlisted, use the direct interpreter module entrypoint, and point uv at the existing cache; do not restore the host environment just to make dependency resolution work.
