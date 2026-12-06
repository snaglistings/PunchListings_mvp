"""Authentication boundary for native FastAPI routes. Consent is registration-only."""
import httpx


def protected_native_route(path: str, method: str) -> bool:
    return method != "OPTIONS" and (
        path == "/api/classify-job"
        or path == "/api/credits/checkout"
        or path.startswith("/api/credits/checkout/status/")
    )


async def policy_session(headers, client_factory=httpx.AsyncClient):
    try:
        async with client_factory(timeout=8.0) as client:
            response = await client.get(
                "http://127.0.0.1:5000/api/auth/session",
                headers={key: headers.get(key, "") for key in ("cookie", "authorization")},
            )
        status = response.json() if response.status_code == 200 else None
        if not isinstance(status, dict) or type(status.get("authenticated")) is not bool:
            raise ValueError("invalid session status")
        if not status["authenticated"]:
            return 401, {"code": "AUTHENTICATION_REQUIRED", "error": "Sign in to continue."}
        return None
    except (httpx.HTTPError, ValueError, TypeError):
        return 503, {"code": "SESSION_STATUS_UNAVAILABLE", "error": "Session status temporarily unavailable. Please retry."}
