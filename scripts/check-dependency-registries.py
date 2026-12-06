"""Reject private or unexpected install URLs in the tracked dependency inputs."""
import json
import pathlib
import re
import sys
import tomllib
from urllib.parse import urlsplit

ROOT = pathlib.Path(__file__).resolve().parents[1]
errors = []
def check(path, value, allowed):
    try:
        u = urlsplit(value)
        if u.scheme != "https" or u.hostname not in allowed or u.username or u.password or u.port not in (None,443):
            errors.append(f"{path}: unexpected dependency source host {u.hostname or 'unknown'}")
    except ValueError:
        errors.append(f"{path}: invalid dependency URL")

npm = json.loads((ROOT / "frontend/package-lock.json").read_text())
for package in npm["packages"].values():
    if package.get("resolved"):
        check("frontend/package-lock.json", package["resolved"], {"registry.npmjs.org"})
for line in (ROOT / "yarn.lock").read_text().splitlines():
    m = re.match(r'\s*resolved\s+"([^"]+)"', line)
    if m:
        check("yarn.lock", m.group(1), {"registry.npmjs.org"})
uv = tomllib.loads((ROOT / "uv.lock").read_text())
for package in uv.get("package", []):
    source = package.get("source", {})
    if "registry" in source:
        check("uv.lock", source["registry"], {"pypi.org"})
    for artifact in [package.get("sdist", {}), *package.get("wheels", [])]:
        if artifact.get("url"):
            check("uv.lock", artifact["url"], {"files.pythonhosted.org"})
for name in ["frontend/package.json","package.json","pyproject.toml","backend/requirements.txt",".replit","start.sh","scripts/post-merge.sh"]:
    if re.search(r'package-firewall\.replit\.|https?://[^/\s"\']*replit\.(?:internal|local)', (ROOT/name).read_text(), re.I):
        errors.append(f"{name}: private Replit dependency source")
if errors:
    print("\n".join(errors), file=sys.stderr)
    sys.exit(1)
print("Dependency registry portability checks passed (npm, Yarn, uv and install configuration)")
