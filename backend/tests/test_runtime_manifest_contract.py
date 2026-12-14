import re
import tomllib
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]


def _requirements(path: Path) -> dict[str, str]:
    result = {}
    for line in path.read_text().splitlines():
        item = line.strip()
        if not item or item.startswith("#"):
            continue
        match = re.match(r"^([A-Za-z0-9_.-]+)(.*)$", item)
        assert match, f"Unrecognized dependency entry: {item}"
        name, specifier = match.groups()
        result[name.lower().replace("_", "-")] = specifier
    return result


def test_pyproject_and_backend_requirements_share_direct_dependency_specs():
    pyproject = tomllib.loads((ROOT / "pyproject.toml").read_text())
    requirements = _requirements(ROOT / "backend" / "requirements.txt")
    locked_project = tomllib.loads((ROOT / "uv.lock").read_text())["package"]
    lock_metadata = next(
        item["metadata"]["requires-dist"]
        for item in locked_project
        if item["name"] == "repl-nix-workspace"
    )
    locked_specs = {
        item["name"].lower().replace("_", "-"): item["specifier"]
        for item in lock_metadata
    }
    for dependency in pyproject["project"]["dependencies"]:
        match = re.match(r"^([A-Za-z0-9_.-]+)(.*)$", dependency)
        assert match, f"Unrecognized pyproject dependency: {dependency}"
        name, specifier = match.groups()
        normalized_name = name.lower().replace("_", "-")
        assert normalized_name in requirements, f"{normalized_name} missing from backend/requirements.txt"
        assert requirements[normalized_name] == specifier, (
            f"{normalized_name} differs: pyproject={specifier!r}, "
            f"requirements={requirements[normalized_name]!r}"
        )
        assert locked_specs.get(normalized_name) == specifier, (
            f"{normalized_name} differs in uv.lock: "
            f"pyproject={specifier!r}, lock={locked_specs.get(normalized_name)!r}"
        )


def test_python_runtime_matches_replit_and_github_actions():
    pyproject = tomllib.loads((ROOT / "pyproject.toml").read_text())
    assert pyproject["project"]["requires-python"] == ">=3.11,<3.12"
    assert "python-3.11" in (ROOT / ".replit").read_text()

    versions = set()
    for workflow in (ROOT / ".github" / "workflows").glob("*.yml"):
        for version in re.findall(r"python-version:\s*['\"]?([^'\"\s]+)", workflow.read_text()):
            versions.add(version)
    assert versions == {"3.11"}
