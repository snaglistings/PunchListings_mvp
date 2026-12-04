#!/bin/bash
# Compatibility entry point for remote callers; recovery has one implementation.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
source "$ROOT/scripts/local-mongo.sh"
case "${1:-watch}" in
  ensure) ensure_local_mongo recover ;;
  watch) watch_local_mongo ;;
  *) echo 'Expected ensure or watch' >&2; exit 2 ;;
esac
