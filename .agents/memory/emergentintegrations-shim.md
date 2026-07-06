---
name: emergentintegrations compatibility shim
description: How the proprietary emergentintegrations package was replaced for Replit
---

## Problem
`emergentintegrations` is an Emergent platform proprietary package, not on public PyPI. It provides `LlmChat`, `UserMessage`, and `StripeCheckout` used in `backend/server.py`.

## Solution
Created `backend/emergentintegrations/` Python package as a shim:
- `llm/chat.py` — `LlmChat` and `UserMessage` using `openai` SDK
- `payments/stripe/checkout.py` — `StripeCheckout` and related classes using `stripe` SDK

## Dependencies Added
`openai>=1.35.0` and `stripe>=9.0.0` in `backend/requirements.txt`.

## LLM Key Format
Emergent LLM keys start with `sk-emergent-`. The shim detects this prefix and sets `base_url=https://api.emergentmind.com/v1`. If the key doesn't start with `sk-emergent-`, it uses the standard OpenAI endpoint.

**Why:** Original package unavailable on Replit's PyPI proxy. The shim preserves the exact same interface so server.py needed no changes.
