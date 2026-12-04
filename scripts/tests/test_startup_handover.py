"""Exercise startup ownership with isolated launchers, never the live services."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
HEADER = (ROOT / "start.sh").read_text().split(
    "\npython3 - <<'PY'\nimport socket, sys\n"
)[0]


class StartupHandoverTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        (self.root / ".git").mkdir()
        (self.root / "frontend").mkdir()
        self.probe = self.root / "probe.sh"
        self.probe.write_text(HEADER + '\necho "PROBE_OWNS_LOCK"\n')
        self.owner = None

    def tearDown(self):
        if self.owner:
            if self.owner.poll() is None:
                self.owner.terminate()
            self.owner.wait(timeout=5)
            self.owner.stdout.close()
        self.temp.cleanup()

    def start_owner(self, mismatch=False):
        launcher = self.root / "start.sh"
        launcher.write_text(
            '#!/bin/bash\n'
            'exec 9>"$(dirname "$0")/.git/punchlistings-start.lock"\n'
            'flock -n 9 || exit 1\n'
            "trap 'exit 0' TERM\n"
            'cd "$(dirname "$0")/frontend"\n'
            'echo READY\n'
            'while true; do sleep 0.1 9>&- & wait $!; done\n'
        )
        self.owner = subprocess.Popen(
            ["bash", "start.sh"], cwd=self.root,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
        )
        self.assertEqual(self.owner.stdout.readline().strip(), "READY")
        stat = Path(f"/proc/{self.owner.pid}/stat").read_text()
        start = stat.rsplit(")", 1)[1].split()[19]
        if mismatch:
            start = "0"
        (self.root / ".git/punchlistings-start.pid").write_text(
            f"{self.owner.pid} {start}\n"
        )

    def probe_start(self):
        return subprocess.run(
            ["bash", str(self.probe)], text=True,
            capture_output=True, timeout=8,
        )

    def test_uncontested_start_acquires_lock(self):
        result = self.probe_start()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("PROBE_OWNS_LOCK", result.stdout)

    def test_duplicate_start_takes_ownership_instead_of_exiting_early(self):
        self.start_owner()
        result = self.probe_start()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("this workflow now owns the application", result.stdout)
        self.assertIn("PROBE_OWNS_LOCK", result.stdout)
        self.owner.wait(timeout=3)

    def test_pid_identity_mismatch_does_not_signal_process(self):
        self.start_owner(mismatch=True)
        result = self.probe_start()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Refusing to stop an unverified process", result.stderr)
        self.assertIsNone(self.owner.poll())
        self.assertNotIn("PROBE_OWNS_LOCK", result.stdout)


if __name__ == "__main__":
    unittest.main()
