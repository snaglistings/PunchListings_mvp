---
name: Isolated Python runtime
description: Python invocation and offline dependency-cache behavior for sanitized isolated test runners.
---

When a test runner uses `env -i`, launch the project-local Python interpreter directly with `-m uvicorn`. The generated `.pythonlibs/bin/uvicorn` wrapper can resolve a different Nix Python and fail to import the project's installed packages when inherited Python environment variables are absent. For offline `uv run`, set `UV_CACHE_DIR` to the existing local uv cache location rather than relying on the runner user's default cache. Preserve the lexical `.pythonlibs/bin/python3` symlink path when passing the interpreter to uv; resolving it to its Nix target can select a different offline cache identity. Treat interpreters in `.pythonlibs/bin` as the backend runtime matrix by default; shared tool interpreters can be newer and should be added explicitly only when they are intended to be supported.

**Why:** Isolated runner attempts showed that the wrapper and default offline cache lookup do not use the already-installed project dependencies. The shared tool Python can also differ from the interpreter the backend actually runs, and resolving the project Python symlink caused uv to miss artifacts available through the workspace path.

**How to apply:** Keep the subprocess environment allowlisted, use the direct interpreter module entrypoint, pass the unresolved workspace Python symlink to uv, and point uv at the existing cache; do not restore the host environment just to make dependency resolution work. Add another interpreter directory to the offline matrix only when that runtime is part of the backend support policy.
