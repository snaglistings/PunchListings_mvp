# Punchlistings

A nationwide home services marketplace connecting homeowners with vetted local service professionals.

## Architecture

- **Frontend**: Next.js 16.5.1 (App Router, Webpack, port 5000) — SSR + API routes + UI
- **Backend**: FastAPI Python (port 8001) — LLM job classification, Stripe payments, weekly scheduler
- **Database**: MongoDB (managed for app runtime; disposable loopback MongoDB for isolated tests)
- **Runtime**: Node.js 20.20+ or 22.x with npm 10.8+; Python 3.11
- **Styling**: Tailwind CSS + shadcn/ui

### Service Flow
```
Browser → Next.js (port 5000)
  ├── Page routes: served directly by Next.js
  ├── /api/* (most): Next.js API routes → MongoDB
  └── /api/classify-job, /api/credits/checkout, /api/credits/packages,
      /api/webhook/stripe → Rewritten to FastAPI (port 8001)
```

## Running

The `Start application` workflow starts FastAPI (uvicorn) on port 8001 and the Next.js development server on port 5000 (the Replit preview). It starts local MongoDB only when `MONGO_URL` explicitly targets loopback; otherwise it uses the configured external database and does not run local recovery.

The frontend regression suite runs on Node.js 22. Node.js 20 is the workspace server runtime; its experimental VM-module test runner has shown intermittent process crashes, so the test runner deliberately selects Node.js 22.

## Environment Variables

Non-secret vars are in `backend/.env` and `frontend/.env`.
Secrets (API keys) are in Replit Secrets.

Key vars:
- `MONGO_URL` — MongoDB connection string (default: `mongodb://localhost:27017`)
- `DB_NAME` — Database name (default: `punchlistings`)
- `JWT_SECRET` — JWT signing secret
- `NEXT_PUBLIC_BACKEND_URL` — Public site URL (leave empty to use relative URLs)
- `BACKEND_URL` — Internal FastAPI URL for server-side calls (default: `http://localhost:8001`)
- `EMERGENT_LLM_KEY` — Emergent LLM API key for job classification
- `STRIPE_API_KEY` — Stripe secret key
- `NEXT_PUBLIC_STRIPE_PK` — Stripe publishable key
- `RESEND_API_KEY` — Resend email API key
- `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` — Twilio SMS credentials

## Collections (MongoDB)

`users`, `pro_profiles`, `client_profiles`, `leads`, `credits_transactions`, `payment_transactions`,
`chat_rooms`, `chat_messages`, `notifications`, `invoices`, `quotes`, `estimate_templates`,
`services`, `categories`, `skills`, `pro_skills`, `settings`, `reviews`, `appointments`,
`schedule_slots`, `forum_posts`, `forum_comments`, `disputes`, `coupons`, `pro_notes`, `pro_projects`

## User Preferences

- Preserve all original APIs, collection names, and business logic exactly
- Do not redesign or simplify any features
- Keep the existing Next.js + FastAPI architecture
