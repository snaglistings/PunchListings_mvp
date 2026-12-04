"""Historical integration tests must never default to a third-party/live app."""
import os
from urllib.parse import urlparse
import pytest


def pytest_configure(config):
    # Unit-only policy_access tests do not need a running staging application.
    os.environ.setdefault("REACT_APP_BACKEND_URL", "http://127.0.0.1:5000")
    host = urlparse(os.environ["REACT_APP_BACKEND_URL"]).hostname
    if host not in {"127.0.0.1","localhost",os.environ.get("REPLIT_DEV_DOMAIN")}:
        raise pytest.UsageError("Refusing integration tests against an external/live application")
