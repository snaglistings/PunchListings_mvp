#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
NODE_BIN=${PUNCHLISTINGS_NODE22_BIN:-}

if [[ -n "$NODE_BIN" ]]; then
  [[ -x "$NODE_BIN" ]] || {
    echo 'PUNCHLISTINGS_NODE22_BIN must point to an executable Node.js 22 binary' >&2
    exit 2
  }
  NODE_VERSION=$("$NODE_BIN" --version)
  [[ "$NODE_VERSION" =~ ^v22\. ]] || {
    echo 'Frontend regression requires Node.js 22; the configured binary is not Node 22' >&2
    exit 2
  }
else
  NODE_BIN=''
  NODE_VERSION=''
  if command -v node >/dev/null 2>&1; then
    candidate=$(command -v node)
    version=$("$candidate" --version 2>/dev/null || true)
    if [[ "$version" =~ ^v22\. ]]; then
      NODE_BIN=$candidate
      NODE_VERSION=$version
    fi
  fi

  if [[ -z "$NODE_BIN" ]]; then
    best=''
    for candidate in /nix/store/*nodejs-22*/bin/node; do
      [[ -x "$candidate" ]] || continue
      version=$("$candidate" --version 2>/dev/null || true)
      [[ "$version" =~ ^v22\. ]] || continue
      if [[ -z "$best" ]] || [[ "$(printf '%s\n%s\n' "$best" "$version" | sort -V | tail -n 1)" == "$version" ]]; then
        best=$version
        NODE_BIN=$candidate
        NODE_VERSION=$version
      fi
    done
  fi

  [[ -n "$NODE_BIN" ]] || {
    echo 'Frontend regression requires Node.js 22; no installed or cached Node 22 runtime was found' >&2
    exit 2
  }
fi

printf 'Running all frontend tests with %s\n' "$NODE_VERSION"
cd "$ROOT/frontend"
exec "$NODE_BIN" --experimental-vm-modules --test --test-concurrency=1 tests/*.test.mjs
