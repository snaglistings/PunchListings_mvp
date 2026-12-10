#!/usr/bin/env python3
"""Fail-closed local FastAPI readiness probe for the process supervisor."""

import argparse
import json
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, file_pointer, code, message, headers, new_url):
        return None


def backend_ready(url="http://127.0.0.1:8001/openapi.json", timeout=1.0):
    try:
        target = urlsplit(url)
        if (
            target.scheme != "http"
            or target.hostname not in {"127.0.0.1", "localhost", "::1"}
            or target.path != "/openapi.json"
            or target.username is not None
            or target.password is not None
            or target.query
            or target.fragment
        ):
            return False
        opener = build_opener(ProxyHandler({}), _NoRedirect)
        request = Request(url, headers={"Accept": "application/json"})
        with opener.open(request, timeout=timeout) as response:
            if response.status != 200:
                return False
            payload = json.loads(response.read(2_000_001))
        return isinstance(payload, dict) and isinstance(payload.get("openapi"), str)
    except (HTTPError, URLError, OSError, ValueError, TypeError, json.JSONDecodeError):
        return False


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:8001/openapi.json")
    parser.add_argument("--timeout", type=float, default=1.0)
    args = parser.parse_args()
    if args.timeout <= 0:
        parser.error("--timeout must be greater than zero")
    return 0 if backend_ready(args.url, args.timeout) else 1


if __name__ == "__main__":
    raise SystemExit(main())
