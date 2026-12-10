"""End-to-end cleanup check for a deliberately failing isolated media run.

Run explicitly with:
  python3 scripts/tests/test_isolated_http_failure_cleanup.py
"""
import os
from pathlib import Path
import re
import socket
import subprocess
import unittest


ROOT = Path(__file__).resolve().parents[2]
RUNNER = ROOT / "scripts" / "run-local-isolated-http-tests.sh"


class IsolatedHttpFailureCleanupTest(unittest.TestCase):
    def test_failing_media_run_cleans_services_ports_and_temporary_fixtures(self):
        env = {
            "PATH": os.environ["PATH"],
            "LANG": "C.UTF-8",
            "CONFIRM_ISOLATED_STAGING": "true",
            "PUNCHLISTINGS_LOCAL_ISOLATED_HTTP_TESTS": "true",
            "PUNCHLISTINGS_LOCAL_HTTP_TEST_SCOPE": "media-lifecycle",
            "PUNCHLISTINGS_LOCAL_HTTP_FAILURE_INJECTION": "landing-media",
        }
        result = subprocess.run(
            ["bash", str(RUNNER)],
            cwd=ROOT,
            env=env,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=900,
            check=False,
        )
        output = result.stdout
        self.assertNotEqual(result.returncode, 0, output)
        self.assertIn("CONTROLLED_FAILURE: landing-media fixtures created", output)
        self.assertIn(
            "PASS: controlled failure removed temporary accounts, media, settings changes, and artifacts.",
            output,
        )
        self.assertIn("Isolated HTTP run failed; bounded service logs follow:", output)
        self.assertIn("--- backend.log ---", output)
        self.assertIn("--- frontend.log ---", output)
        self.assertIn("--- mongod.log ---", output)

        removed = re.search(
            r"CLEANUP: temporary run directory removed: (/tmp/punchlistings-http\.[A-Za-z0-9]+)",
            output,
        )
        self.assertIsNotNone(removed, output)
        self.assertFalse(Path(removed.group(1)).exists(), "isolated run directory remains on disk")

        for port in (42491, 5001, 8002):
            with socket.socket() as probe:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                probe.bind(("127.0.0.1", port))

        leftovers = self._isolated_service_processes()
        self.assertEqual(leftovers, [], f"isolated service processes remain: {leftovers}")

    @staticmethod
    def _isolated_service_processes():
        signatures = (
            (b"mongod", b"--port\x0042491"),
            (b"uvicorn", b"--port\x008002"),
            (b"next", b"5001"),
        )
        leftovers = []
        for proc in Path("/proc").iterdir():
            if not proc.name.isdigit():
                continue
            try:
                cmdline = (proc / "cmdline").read_bytes()
            except (FileNotFoundError, PermissionError, ProcessLookupError):
                continue
            if any(first in cmdline and second in cmdline for first, second in signatures):
                leftovers.append(f"{proc.name}: {cmdline.replace(bytes([0]), b' ').decode(errors='replace')}")
        return leftovers


if __name__ == "__main__":
    unittest.main()
