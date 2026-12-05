---
name: Classification provider constraints
description: Why the app uses Groq and why model availability must be checked live.
---

Preserve the existing Groq provider unless deliberately changing the AI integration.
Previously supplied OpenAI and Google credentials did not have usable quota when the
provider choice was made; the presence of those secrets is not evidence that they work.

**Why:** Groq was the working provider selected after quota failures with the alternatives.
Later, a previously working Groq model became unavailable while the same account still
had access to other models. A `model_not_found` response did not require changing providers.

**How to apply:** Check the provider's live model list before selecting a replacement,
verify the authenticated classification flow, and retain the existing structured response
contract. Do not silently switch providers or assume historical model names remain available.
