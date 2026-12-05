"""Consent boundary for native FastAPI routes, including direct backend access."""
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
                "http://127.0.0.1:5000/api/legal?status=1",
                headers={key: headers.get(key, "") for key in ("cookie", "authorization")},
            )
        status = response.json() if response.status_code == 200 else None
        if not isinstance(status, dict) or type(status.get("authenticated")) is not bool or type(status.get("required")) is not bool:
            raise ValueError("invalid policy status")
        if not status["authenticated"]:
            return 401, {"code": "AUTHENTICATION_REQUIRED", "error": "Sign in to continue."}
        if status["required"]:
            return 428, {"code": "POLICY_ACCEPTANCE_REQUIRED", "error": "Review and accept all three current policies."}
        return None
    except (httpx.HTTPError, ValueError, TypeError):
        return 503, {"code": "POLICY_STATUS_UNAVAILABLE", "error": "Policy status temporarily unavailable. Please retry."}
