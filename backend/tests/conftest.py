"""Integration tests only run on the dedicated disposable staging runtime."""
import os
import pytest

def pytest_configure(config):
    os.environ.setdefault("REACT_APP_BACKEND_URL","http://127.0.0.1:5000")
    if os.environ["REACT_APP_BACKEND_URL"] != "http://127.0.0.1:5000":
        raise pytest.UsageError("Refusing integration tests against a non-isolated application")

def pytest_collection_modifyitems(config,items):
    import re
    name=os.environ.get("DB_NAME","")
    safe=(os.environ.get("CONFIRM_ISOLATED_STAGING")=="true" and re.fullmatch(r"policy_staging_[A-Za-z0-9_]+",name) and os.environ.get("MONGO_URL")==f"mongodb://127.0.0.1:42491/{name}")
    if not safe and any(not item.nodeid.startswith("backend/tests/test_policy_access.py") and "test_policy_access.py::" not in item.nodeid for item in items):
        raise pytest.UsageError("Full integration suite requires explicit isolated staging configuration")
