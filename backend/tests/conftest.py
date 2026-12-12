"""Integration tests require a loopback app and explicitly disposable MongoDB."""
import os
import re
import pytest

CI_BASE_URL = "http://127.0.0.1:5000"
LOCAL_BASE_URL = "http://127.0.0.1:5001"
LOCAL_ISOLATED_FLAG = "PUNCHLISTINGS_LOCAL_ISOLATED_HTTP_TESTS"
HTTP_SUITES = {
    "test_auto_match_photos.py",
    "test_session9_features.py",
    "test_session10_features.py",
    "test_session11_send_docs.py",
}
PROVIDER_KEYS = (
    "RESEND_API_KEY", "STRIPE_API_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET",
    "TWILIO_AUTH_TOKEN", "TWILIO_ACCOUNT_SID", "OPENAI_API_KEY", "GROQ_API_KEY",
    "GOOGLE_AI_API_KEY", "GOOGLE_PLACES_API_KEY", "GOOGLE_OAUTH_CLIENT_ID",
    "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_BUSINESS_CLIENT_ID",
    "GOOGLE_BUSINESS_CLIENT_SECRET", "GOOGLE_BUSINESS_TOKEN_ENCRYPTION_KEY",
    "EMERGENT_LLM_KEY",
    "LANDING_MEDIA_BUCKET_ID", "PRODUCTION_LANDING_MEDIA_BUCKET_ID",
    "NEXT_PUBLIC_STRIPE_PK", "VAPID_PRIVATE_KEY",
)


def pytest_configure(config):
    local_isolated = os.environ.get(LOCAL_ISOLATED_FLAG) == "true"
    if local_isolated and os.environ.get("GITHUB_ACTIONS") == "true":
        raise pytest.UsageError("Local isolated HTTP mode cannot be combined with hosted CI mode")
    expected = LOCAL_BASE_URL if local_isolated else CI_BASE_URL
    os.environ.setdefault("REACT_APP_BACKEND_URL", expected)
    if os.environ["REACT_APP_BACKEND_URL"] != expected:
        raise pytest.UsageError("Refusing HTTP tests against an unapproved loopback origin")


def pytest_collection_modifyitems(config, items):
    name = os.environ.get("DB_NAME", "")
    database_safe = (
        os.environ.get("CONFIRM_ISOLATED_STAGING") == "true"
        and re.fullmatch(r"policy_staging_[A-Za-z0-9_]+", name)
        and os.environ.get("MONGO_URL") == f"mongodb://127.0.0.1:42491/{name}"
        and os.environ.get("APP_ENV") == "isolated"
        and os.environ.get("TWILIO_MODE") == "mock"
        and os.environ.get("SMS_LIVE_APPROVED") == "false"
        and os.environ.get("EMAIL_PROVIDER_ENABLED") == "false"
        and not any(os.environ.get(key) for key in PROVIDER_KEYS)
    )
    if not database_safe and any(
        "test_policy_access.py::" not in item.nodeid for item in items
    ):
        raise pytest.UsageError("Tests require explicitly confirmed isolated DB and disabled providers")

    contains_http_suites = any(
        item.nodeid.rsplit("/", 1)[-1].split("::", 1)[0] in HTTP_SUITES
        for item in items
    )
    if contains_http_suites:
        local_isolated = os.environ.get(LOCAL_ISOLATED_FLAG) == "true"
        hosted_ci = os.environ.get("GITHUB_ACTIONS") == "true"
        runner_url = os.environ.get("REACT_APP_BACKEND_URL")
        runner_safe = (
            local_isolated
            and not hosted_ci
            and runner_url == LOCAL_BASE_URL
        ) or (
            hosted_ci
            and not local_isolated
            and runner_url == CI_BASE_URL
        )
        if not database_safe or not runner_safe:
            raise pytest.UsageError("HTTP suites require an explicitly isolated loopback application")
