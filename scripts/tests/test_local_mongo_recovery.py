"""Test recovery decisions with mocked probes; never stop the live database."""
from pathlib import Path
import subprocess
import unittest


HELPER = Path(__file__).resolve().parents[1] / "local-mongo.sh"


class LocalMongoRecoveryTests(unittest.TestCase):
    def run_shell(self, body):
        return subprocess.run(
            ["bash", "-c", 'set -euo pipefail; source "$1"; ' + body, "test", str(HELPER)],
            capture_output=True, text=True, timeout=5,
        )

    def test_healthy_database_does_not_restart(self):
        result = self.run_shell("""
            ticks=0
            sleep() { ticks=$((ticks+1)); (( ticks < 3 )); }
            mongo_ready() { return 0; }
            ensure_local_mongo() { echo UNEXPECTED_RESTART; return 1; }
            watch_local_mongo
        """)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("UNEXPECTED_RESTART", result.stdout)

    def test_connection_loss_recovers_and_keeps_monitoring(self):
        result = self.run_shell("""
            ticks=0; ready=1
            sleep() { ticks=$((ticks+1)); (( ticks < 4 )); }
            mongo_ready() { return "$ready"; }
            ensure_local_mongo() { ready=0; echo RECOVERY_CALLED; return 0; }
            watch_local_mongo
        """)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.count("RECOVERY_CALLED"), 1)
        self.assertIn("MongoDB recovered", result.stdout)

    def test_failed_recovery_exits_nonzero(self):
        result = self.run_shell("""
            sleep() { :; }
            mongo_ready() { return 1; }
            ensure_local_mongo() { return 1; }
            watch_local_mongo
        """)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Recovery failed", result.stdout)

    def test_repeated_crashes_have_bounded_recovery(self):
        result = self.run_shell("""
            sleep() { :; }
            mongo_ready() { return 1; }
            ensure_local_mongo() { echo RECOVERY_CALLED; return 0; }
            watch_local_mongo
        """)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout.count("RECOVERY_CALLED"), 3)
        self.assertIn("more than three recoveries", result.stdout)

    def test_unresponsive_existing_process_is_not_duplicated(self):
        result = self.run_shell("""
            sleep() { :; }
            mongo_ready() { return 1; }
            pgrep() { return 0; }
            mongod() { echo UNEXPECTED_DAEMON; return 0; }
            ensure_local_mongo
        """)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("UNEXPECTED_DAEMON", result.stdout)
        self.assertIn("refusing to launch a second daemon", result.stdout)


if __name__ == "__main__":
    unittest.main()
