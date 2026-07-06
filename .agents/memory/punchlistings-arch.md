---
name: Punchlistings Replit architecture
description: Service layout, port assignments, and proxy config for the Punchlistings app on Replit
---

## Architecture
- **Next.js**: port 5000 (webview, main entry point for users)
- **FastAPI (Python)**: port 8001 (console workflow, internal)
- **MongoDB**: localhost:27017 (started by start.sh via mongod --fork)

## Startup
`start.sh` at workspace root starts all three services. One workflow: "Start application".

## Route Proxying
`frontend/next.config.js` has `beforeFiles` rewrites:
- `/api/classify-job` → FastAPI
- `/api/credits/packages` → FastAPI
- `/api/credits/checkout` → FastAPI  
- `/api/webhook/stripe` → FastAPI
All other `/api/*` routes are handled by Next.js API routes natively.

## Key Env Vars
- `BACKEND_URL=http://localhost:8001` — server-side FastAPI calls
- `NEXT_PUBLIC_BACKEND_URL=` — empty (use relative URLs)
- `MONGO_URL=mongodb://localhost:27017`
- `DB_NAME=punchlistings`

**Why:** FastAPI was originally the single entry point (via Nginx proxy). On Replit with no Nginx, Next.js becomes the entry point and rewrites replace the Nginx routing.
