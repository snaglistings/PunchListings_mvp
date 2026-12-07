import importlib.util
import os
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("supervisor_log", Path(__file__).resolve().parents[1] / "supervisor-log.py")
log = importlib.util.module_from_spec(spec)
spec.loader.exec_module(log)

class SupervisorLogTests(unittest.TestCase):
    def test_rotation_retains_only_current_and_previous_private_files(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "log"
            for i in range(12):
                log.append_event(p, str(i) + "x" * 39, max_bytes=128)
            self.assertEqual({x.name for x in Path(d).iterdir()}, {"log", "log.1"})
            for f in Path(d).iterdir():
                self.assertLessEqual(f.stat().st_size, 128)
                self.assertEqual(f.stat().st_mode & 0o777, 0o600)
            self.assertIn("11xxx", p.read_text())
            self.assertIn("8xxx", (Path(d) / "log.1").read_text())

    def test_existing_permissions_and_line_boundaries(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "log"
            p.write_text("prior\n")
            p.chmod(0o644)
            log.append_event(p, "one\ntwo\rthree")
            self.assertEqual(p.stat().st_mode & 0o777, 0o600)
            self.assertEqual(p.read_text().splitlines(), ["prior", r"one\ntwo\rthree"])

    def test_symlink_and_hardlink_are_not_modified(self):
        with tempfile.TemporaryDirectory() as d:
            target = Path(d) / "target"
            target.write_text("untouched")
            p = Path(d) / "log"
            p.symlink_to(target)
            with self.assertRaises(OSError):
                log.append_event(p, "bad")
            p.unlink()
            os.link(target, p)
            with self.assertRaises(OSError):
                log.append_event(p, "bad")
            self.assertEqual(target.read_text(), "untouched")

    def test_oversized_event_is_omitted(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "log"
            log.append_event(p, "secret" * 100, max_bytes=128)
            self.assertIn("oversized diagnostic omitted", p.read_text())
            self.assertNotIn("secret", p.read_text())

if __name__ == "__main__":
    unittest.main()
