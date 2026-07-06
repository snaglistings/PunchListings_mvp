---
name: classify-job LLM provider
description: Which AI provider powers /api/classify-job and why Groq was chosen over OpenAI/Google.
---

## Current provider: Groq
- Route: `POST /api/classify-job` (FastAPI, `backend/server.py`)
- Model: `llama-3.1-8b-instant`
- API key env var: `GROQ_API_KEY` (Replit Secret)
- Shim: `backend/emergentintegrations/llm/chat.py` — provider `"groq"`, base URL `https://api.groq.com/openai/v1`

## Why Groq (not OpenAI or Google)
- OpenAI key (`OPENAI_API_KEY`) was provided but had no billing credits (`insufficient_quota`).
- Google AI Studio key (`GOOGLE_AI_API_KEY`) was provided but all Gemini models showed `free_tier limit: 0` — the project had free tier disabled at the project level (likely a Workspace/org account).
- Groq has a genuine free tier (no billing required, 6,000 req/min) and is OpenAI-API-compatible.

**Why:** Both OpenAI and Google keys were available but neither had working quota. Groq is the only zero-billing option confirmed working.

## Shim provider routing (backend/emergentintegrations/llm/chat.py)
- `"groq"` → `GROQ_API_KEY`, base URL `https://api.groq.com/openai/v1`
- `"google"` → `GOOGLE_AI_API_KEY`, base URL `https://generativelanguage.googleapis.com/v1beta/openai/`
- `"openai"` → `OPENAI_API_KEY` → `EMERGENT_LLM_KEY` fallback, standard OpenAI base URL
- Unknown provider raises `ValueError` immediately.

## Error handling in classify_job
- Missing `GROQ_API_KEY` → 503 before attempting the call.
- 429 / rate_limit → 503 retryable with friendly message.
- quota / billing → 503 non-retryable with friendly message.
- Generic → 500 with friendly message. No raw provider errors leaked to client.

## Frontend fallback (frontend/app/jobs/new/page.js)
- 401 (not signed in) → synthetic `aiResult._manual=true`, advances to review step so user can fill in manually.
- 503/500 errors → same manual fallback via catch block. User never stuck on describe step.
