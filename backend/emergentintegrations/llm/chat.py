"""
Compatibility shim for emergentintegrations.llm.chat.
Wraps the openai SDK to provide the same LlmChat / UserMessage interface.
"""
from __future__ import annotations
import os

try:
    from openai import AsyncOpenAI
except ImportError:
    AsyncOpenAI = None  # type: ignore


class UserMessage:
    def __init__(self, text: str):
        self.text = text


class LlmChat:
    def __init__(self, api_key: str, session_id: str, system_message: str = ""):
        self._api_key = api_key
        self._session_id = session_id
        self._system_message = system_message
        self._model = "gpt-4o-mini"
        self._provider = "openai"
        self._messages: list[dict] = []
        if system_message:
            self._messages.append({"role": "system", "content": system_message})

    def with_model(self, provider: str, model: str) -> "LlmChat":
        self._provider = provider
        self._model = model
        return self

    async def send_message(self, message: UserMessage) -> str:
        if AsyncOpenAI is None:
            raise RuntimeError(
                "openai package is not installed. Run: pip install openai"
            )

        # Determine base URL — Emergent LLM keys use a proxy endpoint
        # Fall back to standard OpenAI if the key looks like a standard OpenAI key
        api_key = self._api_key or os.environ.get("EMERGENT_LLM_KEY", "")
        base_url = None
        if api_key.startswith("sk-emergent-"):
            # Emergent proxy endpoint compatible with OpenAI SDK
            base_url = "https://api.emergentmind.com/v1"

        client = AsyncOpenAI(api_key=api_key, base_url=base_url)

        self._messages.append({"role": "user", "content": message.text})

        response = await client.chat.completions.create(
            model=self._model,
            messages=self._messages,
        )
        reply = response.choices[0].message.content or ""
        self._messages.append({"role": "assistant", "content": reply})
        return reply
