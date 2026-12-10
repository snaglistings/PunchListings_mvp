"""End-to-end cleanup check for a deliberately failing isolated media run.

Run explicitly with:
  python3 scripts/tests/test_isolated_http_failure_cleanup.py
"""
import os
from pathlib import Path
import re
import select
import signal
import socket
import subprocess
import time
import unittest


ROOT = Path(__file__).resolve().parents[2]
RUNNER = ROOT / "scripts" / "run-local-isolated-http-tests.sh"


class IsolatedHttpFailureCleanupTest(unittest.TestCase):
    def test_frontend_startup_failure_stops_ready_services_and_bounds_logs(self):
        env = {
            "PATH": os.environ["PATH"],
            "LANG": "C.UTF-8",
            "CONFIRM_ISOLATED_STAGING": "true",
            "PUNCHLISTINGS_LOCAL_ISOLATED_HTTP_TESTS": "true",
            "PUNCHLISTINGS_LOCAL_HTTP_TEST_SCOPE": "share-invoice-render",
            "PUNCHLISTINGS_LOCAL_HTTP_FAILURE_INJECTION": "frontend-startup",
        }
        process = subprocess.Popen(
            ["bash", str(RUNNER)],
            cwd=ROOT,
            env=env,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            bufsize=1,
        )
        output_lines = []
        injection_line = None
        groups_at_injection = {}
        deadline = time.monotonic() + 600
        try:
            while time.monotonic() < deadline:
                readable, _, _ = select.select([process.stdout], [], [], 1)
                if readable:
                    line = process.stdout.readline()
                    if line:
                        output_lines.append(line)
                        if line.startswith("STARTUP_FAILURE_INJECTED:"):
                            injection_line = line
                            groups_at_injection = self._isolated_service_process_groups()
                            break
                if process.poll() is not None:
                    break
        finally:
            if process.poll() is None and injection_line is None:
                process.kill()

        try:
            remaining, _ = process.communicate(timeout=120)
        except subprocess.TimeoutExpired:
            process.kill()
            remaining, _ = process.communicate(timeout=10)
            self.fail(
                "runner did not finish cleanup after frontend startup failure:\n"
                + "".join(output_lines)
                + remaining
            )
        output = "".join(output_lines) + remaining

        self.assertIsNotNone(injection_line, output)
        self.assertNotEqual(process.returncode, 0, output)
        self.assertIn("mongod", groups_at_injection, groups_at_injection)
        self.assertIn("uvicorn", groups_at_injection, groups_at_injection)
        self.assertIn("Isolated frontend startup failed with status 73", output)
        self.assertIn("Isolated HTTP run failed; bounded service logs follow:", output)
        self.assertIn("--- backend.log ---", output)
        self.assertIn("--- frontend.log ---", output)
        self.assertIn("--- mongod.log ---", output)
        self.assertIn("CONTROLLED_FAILURE: frontend startup failed", output)
        self.assertIn("STARTUP_LOG_LINE_120", output)
        self.assertNotIn("STARTUP_LOG_LINE_001", output)

        frontend_logs = output.partition("--- frontend.log ---")[2].partition("--- mongod.log ---")[0]
        emitted_startup_lines = [
            line for line in frontend_logs.splitlines()
            if line.startswith("STARTUP_LOG_LINE_")
        ]
        self.assertLessEqual(len(emitted_startup_lines), 80, frontend_logs)

        removed = re.search(
            r"CLEANUP: temporary run directory removed: (/tmp/punchlistings-http\.[A-Za-z0-9]+)",
            output,
        )
        self.assertIsNotNone(removed, output)
        run_dir = removed.group(1)
        self.assertFalse(Path(run_dir).exists(), "isolated run directory remains on disk")
        self.assertEqual(
            self._isolated_service_processes(),
            [],
            "isolated service processes remain after startup failure",
        )
        for _, group_id in groups_at_injection.values():
            self.assertEqual(
                self._process_group_members(group_id),
                [],
                f"process group {group_id} remains after startup failure",
            )
        for port in (42491, 5001, 8002):
            with socket.socket() as probe:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                probe.bind(("127.0.0.1", port))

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

    def test_sigterm_stops_services_releases_ports_and_removes_temporary_files(self):
        env = {
            "PATH": os.environ["PATH"],
            "LANG": "C.UTF-8",
            "CONFIRM_ISOLATED_STAGING": "true",
            "PUNCHLISTINGS_LOCAL_ISOLATED_HTTP_TESTS": "true",
            "PUNCHLISTINGS_LOCAL_HTTP_TEST_SCOPE": "share-invoice-render",
            "PUNCHLISTINGS_LOCAL_HTTP_PAUSE_AFTER_READY": "true",
        }
        process = subprocess.Popen(
            ["bash", str(RUNNER)],
            cwd=ROOT,
            env=env,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            bufsize=1,
        )
        output_lines = []
        ready_line = None
        run_dir = None
        run_dir_existed_at_pause = False
        services_at_pause = []
        deadline = time.monotonic() + 600
        try:
            while time.monotonic() < deadline:
                readable, _, _ = select.select([process.stdout], [], [], 1)
                if readable:
                    line = process.stdout.readline()
                    if line:
                        output_lines.append(line)
                        if line.startswith("INTERRUPT_TEST_READY: "):
                            ready_line = line
                            break
                if process.poll() is not None:
                    break
            if ready_line is not None:
                run_dir = ready_line.partition(": ")[2].strip()
                run_dir_existed_at_pause = Path(run_dir).is_dir()
                services_at_pause = self._isolated_service_processes()
        finally:
            if process.poll() is None:
                process.send_signal(signal.SIGTERM)

        try:
            remaining, _ = process.communicate(timeout=120)
        except subprocess.TimeoutExpired:
            process.kill()
            remaining, _ = process.communicate(timeout=10)
            self.fail(
                "runner did not finish cleanup after SIGTERM:\n"
                + "".join(output_lines)
                + remaining
            )
        output = "".join(output_lines) + remaining

        self.assertEqual(process.returncode, 143, output)
        self.assertIsNotNone(ready_line, output)
        self.assertIsNotNone(run_dir, output)
        self.assertRegex(run_dir, r"^/tmp/punchlistings-http\.[A-Za-z0-9]+$")
        self.assertTrue(run_dir_existed_at_pause, "run directory was not present at the pause")
        self.assertGreaterEqual(
            len(services_at_pause),
            3,
            f"expected MongoDB, backend, and frontend before SIGTERM: {services_at_pause}",
        )
        for service in ("mongod", "uvicorn", "next"):
            self.assertTrue(
                any(service in process.lower() for process in services_at_pause),
                f"{service} was not running at the SIGTERM pause: {services_at_pause}",
            )
        self.assertIn("Isolated HTTP run failed; bounded service logs follow:", output)
        self.assertIn("--- backend.log ---", output)
        self.assertIn("--- frontend.log ---", output)
        self.assertIn("--- mongod.log ---", output)
        self.assertIn(
            f"CLEANUP: temporary run directory removed: {run_dir}",
            output,
        )
        self.assertFalse(Path(run_dir).exists(), "isolated run directory remains on disk")

        for port in (42491, 5001, 8002):
            with socket.socket() as probe:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                probe.bind(("127.0.0.1", port))

        leftovers = self._isolated_service_processes()
        self.assertEqual(
            leftovers,
            [],
            f"isolated service processes remain after SIGTERM: {leftovers}; "
            f"processes observed at pause: {services_at_pause}",
        )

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

    @staticmethod
    def _isolated_service_process_groups():
        signatures = {
            "mongod": (b"mongod", b"--port\x0042491"),
            "uvicorn": (b"uvicorn", b"--port\x008002"),
            "next": (b"next", b"5001"),
        }
        groups = {}
        for proc in Path("/proc").iterdir():
            if not proc.name.isdigit():
                continue
            try:
                cmdline = (proc / "cmdline").read_bytes()
                stat = (proc / "stat").read_text()
            except (FileNotFoundError, PermissionError, ProcessLookupError):
                continue
            for name, (first, second) in signatures.items():
                if first in cmdline and second in cmdline:
                    fields = stat.rsplit(")", 1)[1].split()
                    groups[name] = (int(proc.name), int(fields[2]))
        return groups

    @staticmethod
    def _process_group_members(group_id):
        members = []
        for proc in Path("/proc").iterdir():
            if not proc.name.isdigit():
                continue
            try:
                fields = (proc / "stat").read_text().rsplit(")", 1)[1].split()
            except (FileNotFoundError, PermissionError, ProcessLookupError):
                continue
            if fields[2].isdigit() and int(fields[2]) == group_id:
                members.append(proc.name)
        return members


if __name__ == "__main__":
    unittest.main()
