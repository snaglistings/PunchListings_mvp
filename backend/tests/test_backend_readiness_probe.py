import importlib.util
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


PROBE_PATH = Path(__file__).resolve().parents[2] / "scripts" / "backend-readiness-probe.py"
SPEC = importlib.util.spec_from_file_location("backend_readiness_probe", PROBE_PATH)
probe_module = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = probe_module
SPEC.loader.exec_module(probe_module)


class _Handler(BaseHTTPRequestHandler):
    status = 200
    body = {"openapi": "3.1.0"}

    def do_GET(self):
        if self.path != "/openapi.json":
            self.send_error(404)
            return
        payload = json.dumps(self.body).encode()
        self.send_response(self.status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, *_args):
        pass


def _serve(status=200, body=None):
    handler = type(
        "FixtureHandler",
        (_Handler,),
        {"status": status, "body": _Handler.body if body is None else body},
    )
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, thread


def test_local_openapi_response_qualifies_fastapi_listener():
    server, thread = _serve()
    try:
        url = f"http://127.0.0.1:{server.server_port}/openapi.json"
        assert probe_module.backend_ready(url, timeout=1)
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=1)


def test_probe_rejects_http_errors_and_invalid_openapi_payloads():
    for status, body in ((503, {"openapi": "3.1.0"}), (200, {"paths": {}})):
        server, thread = _serve(status, body)
        try:
            url = f"http://127.0.0.1:{server.server_port}/openapi.json"
            assert not probe_module.backend_ready(url, timeout=1)
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=1)


def test_probe_refuses_non_loopback_targets_before_network_access():
    assert not probe_module.backend_ready(
        "https://example.invalid/openapi.json",
        timeout=1,
    )
    assert not probe_module.backend_ready(
        "http://127.0.0.1:8001/other",
        timeout=1,
    )
