"""
Compatibility shim for emergentintegrations.llm.chat.
Wraps the openai SDK to provide the same LlmChat / UserMessage interface.

Supported providers (set via with_model):
  "groq"    — Groq (free tier, OpenAI-compatible).
               Uses GROQ_API_KEY env var.
               Base URL: https://api.groq.com/openai/v1
  "google"  — Google Gemini via its OpenAI-compatible endpoint.
               Uses GOOGLE_AI_API_KEY env var.
               Base URL: https://generativelanguage.googleapis.com/v1beta/openai/
  "openai"  — Standard OpenAI API.
               Uses OPENAI_API_KEY env var (falls back to EMERGENT_LLM_KEY).
"""
from __future__ import annotations
import os

try:
    from openai import AsyncOpenAI
except ImportError:
    AsyncOpenAI = None  # type: ignore

# Provider base URLs (all OpenAI-compatible)
_GROQ_BASE_URL   = "https://api.groq.com/openai/v1"
_GOOGLE_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"


class UserMessage:
    def __init__(self, text: str):
        self.text = text


class LlmChat:
    def __init__(self, api_key: str, session_id: str, system_message: str = ""):
        self._api_key = api_key
        self._session_id = session_id
        self._system_message = system_message
        self._model = "llama-3.1-8b-instant"
        self._provider = "groq"
        self._messages: list[dict] = []
        if system_message:
            self._messages.append({"role": "system", "content": system_message})

    _KNOWN_PROVIDERS = {"groq", "google", "openai"}

    def with_model(self, provider: str, model: str) -> "LlmChat":
        if provider not in self._KNOWN_PROVIDERS:
            raise ValueError(f"Unknown LLM provider '{provider}'. Choose from: {self._KNOWN_PROVIDERS}")
        self._provider = provider
        self._model = model
        return self

    async def send_message(self, message: UserMessage) -> str:
        if AsyncOpenAI is None:
            raise RuntimeError(
                "openai package is not installed. Run: pip install openai"
            )

        if self._provider == "groq":
            api_key = self._api_key or os.environ.get("GROQ_API_KEY", "")
            base_url = _GROQ_BASE_URL
        elif self._provider == "google":
            api_key = self._api_key or os.environ.get("GOOGLE_AI_API_KEY", "")
            base_url = _GOOGLE_BASE_URL
        else:
            # openai / legacy fallback
            api_key = self._api_key or os.environ.get("OPENAI_API_KEY", "") or os.environ.get("EMERGENT_LLM_KEY", "")
            base_url = None

        client = AsyncOpenAI(api_key=api_key, base_url=base_url)

        self._messages.append({"role": "user", "content": message.text})

        response = await client.chat.completions.create(
            model=self._model,
            messages=self._messages,
        )
        reply = response.choices[0].message.content or ""
        self._messages.append({"role": "assistant", "content": reply})
        return reply
