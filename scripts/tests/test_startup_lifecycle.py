"""Exercise the full supervisor with isolated fake services, not real app PIDs."""
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[2]


class StartupLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="policy-supervisor-")
        self.root = Path(self.temp.name)
        for directory in [".git", "scripts", "bin", "backend", "frontend/node_modules/next"]:
            (self.root / directory).mkdir(parents=True, exist_ok=True)
        source = (ROOT / "start.sh").read_text()
        # This copy starts no HTTP servers; don't conflict with the real preview.
        source = source.replace("for port in (5000, 8001):", "for port in ():")
        (self.root / "start.sh").write_text(source)
        (self.root / "scripts/local-mongo.sh").write_text("""
ensure_local_mongo() { return 0; }
watch_local_mongo() {
  trap 'echo database:stopped >> "$SERVICE_EVENTS"; exit 0' TERM
  echo database:started >> "$SERVICE_EVENTS"
  while :; do sleep 1; done
}
""")
        service = """#!/usr/bin/env python3
import os, signal, sys, time
from pathlib import Path
kind = Path(sys.argv[0]).name
events = Path(os.environ['SERVICE_EVENTS'])
def record(text):
    with events.open('a') as f: f.write(kind + ':' + text + '\\n')
def stop(*args):
    record('stopped')
    raise SystemExit(143)
signal.signal(signal.SIGTERM, stop)
record('started')
while True:
    if kind == 'npm' and Path(os.environ['FAIL_FRONTEND']).exists():
        record('failed')
        raise SystemExit(17)
    time.sleep(.02)
"""
        for name, text in {
            "npm": service, "uvicorn": service,
            "pip": "#!/bin/sh\nexit 0\n",
            "node": "#!/bin/sh\necho local\n",
            "mongod": "#!/bin/sh\nexit 0\n",
        }.items():
            target = self.root / "bin" / name
            target.write_text(text)
            target.chmod(0o755)
        self.events = self.root / "events"
        self.marker = self.root / "fail"
        env = {**os.environ, "PATH": str(self.root / "bin") + ":" + os.environ["PATH"],
               "SERVICE_EVENTS": str(self.events), "FAIL_FRONTEND": str(self.marker)}
        self.log = (self.root / "output").open("w")
        self.process = subprocess.Popen(["bash",str(self.root / "start.sh")], env=env, stdout=self.log, stderr=self.log)
        self.wait_for("npm:started")
        self.wait_for("uvicorn:started")
        self.wait_for("database:started")

    def wait_for(self, text):
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            if self.events.exists() and text in self.events.read_text():
                return
            time.sleep(.02)
        self.fail(f"Missing {text}; {(self.root/'output').read_text()}")

    def tearDown(self):
        if self.process.poll() is None:
            self.process.terminate()
            self.process.wait(timeout=8)
        self.log.close()
        self.temp.cleanup()

    def test_shutdown_stops_frontend_backend_and_database_monitor(self):
        self.process.terminate()
        self.assertEqual(self.process.wait(timeout=8),143)
        for name in ["npm","uvicorn","database"]:
            self.wait_for(name+":stopped")
        self.assertFalse((self.root/".git/punchlistings-start.pid").exists())

    def test_service_failure_preserves_exit_code_and_stops_siblings(self):
        self.marker.touch()
        self.assertEqual(self.process.wait(timeout=8),17)
        self.wait_for("uvicorn:stopped")
        self.wait_for("database:stopped")
        self.assertIn("Next.js exited with status 17",(self.root/"output").read_text())
        self.assertFalse((self.root/".git/punchlistings-start.pid").exists())
