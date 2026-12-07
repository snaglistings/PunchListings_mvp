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
    if safe:
        return
    # Only these exact checked-in mock-provider modules can run in the
    # dedicated CI Mongo job. No general integration bypass or path substring match.
    from pathlib import Path
    root=Path(__file__).resolve().parent
    selected={Path(item.path).resolve() for item in items}
    if selected <= {root/"test_policy_access.py"}:
        return
    groq={root/"test_groq_classification.py",root/"test_groq_live_qualification.py",root/"test_groq_budget.py"}
    if selected and selected <= groq:
        import sys
        sys.path.insert(0,str(root.parent))
        from groq_live_qualification import check_environment
        try:
            check_environment(os.environ)
        except RuntimeError as exc:
            raise pytest.UsageError("Dedicated disposable mock Groq runner required") from exc
        return
    raise pytest.UsageError("Full integration suite requires explicit isolated staging configuration")
