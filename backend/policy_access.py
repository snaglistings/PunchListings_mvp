"""Authentication boundary for native FastAPI routes. Consent is registration-only."""
import httpx
from bson import ObjectId


def account_record_binding(user):
    value = user.get('_id')
    if isinstance(value, str) and value and len(value.encode('utf-16-le', errors='surrogatepass')) // 2 <= 512:
        return 'string:' + value
    if isinstance(value, ObjectId):
        return 'objectid:' + str(value)
    return None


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


async def current_native_account(D, payload, required_role=None):
    """Resolve the current account, not just the signed role claim."""
    if not isinstance(payload, dict) or payload.get('type') != 'access':
        return None
    subject = payload.get('sub')
    if not isinstance(subject, str) or not subject.strip():
        return None
    rows = await D['users'].find({'id': subject}, {'password': 0}).limit(2).to_list(length=2)
    if len(rows) != 1 or rows[0].get('_id') is None:
        return None
    user = rows[0]
    role = user.get('role')
    if role not in ('client', 'pro', 'admin', 'subAdmin', 'moderator') or user.get('status') not in (None, 'active'):
        return None
    if required_role is not None and role != required_role:
        return None
    if 'record' in payload:
        binding = account_record_binding(user)
        if role not in ('client', 'pro') or binding is None or payload['record'] != binding:
            return None
    if ('role' in payload and payload['role'] != role) or ('email' in payload and payload['email'] != user.get('email')):
        return None
    current, claimed = user.get('tokenVersion', 0), payload.get('tv', 0)
    if current is None: current = 0
    if claimed is None: claimed = 0
    if type(current) is not int or type(claimed) is not int or current < 0 or current != claimed:
        return None
    return user
