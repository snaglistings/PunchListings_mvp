import pathlib
import sys
import tempfile
import unittest
from subprocess import CompletedProcess

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

import offline_backend_preflight as preflight  # noqa: E402


class OfflineBackendPreflightTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp_dir.name)
        (self.root / "backend").mkdir()
        (self.root / "pyproject.toml").write_text(
            '[project]\nrequires-python = ">=3.11,<3.12"\n',
            encoding="utf-8",
        )
        (self.root / "backend" / "requirements.txt").write_text(
            "# Supported Python range: >=3.11,<3.12 "
            "(keep in sync with pyproject.toml).\n"
            "fastapi==0.140.0\n",
            encoding="utf-8",
        )
        self.python_dir = self.root / "python"
        self.python_dir.mkdir()
        self.python = self.python_dir / "python3"
        self.python.write_text(
            "# test interpreter placeholder\n",
            encoding="utf-8",
        )
        self.python.chmod(0o755)

    def tearDown(self):
        self.temp_dir.cleanup()

    def make_runner(
        self, python_version="3.11", lock_result=None, dependency_result=None
    ):
        calls = []

        def runner(command, **kwargs):
            calls.append((command, kwargs))
            if command[0] == "uv" and command[1:4] == [
                "lock",
                "--check",
                "--offline",
            ]:
                return lock_result or CompletedProcess(
                    command, 0, stdout="lock okay", stderr=""
                )
            if command[0] == "uv" and command[1] == "run":
                return dependency_result or CompletedProcess(
                    command, 0, "backend dependencies ready", ""
                )
            if command[1:2] == ["-c"]:
                return CompletedProcess(command, 0, f"{python_version}\n", "")
            self.fail(f"Unexpected command: {command}")

        return runner, calls

    def test_success_checks_lock_and_dependencies_offline(self):
        runner, calls = self.make_runner()
        emitted = []

        preflight.run_preflight(
            self.root,
            [self.python_dir],
            runner=runner,
            emit=emitted.append,
        )

        uv_commands = [command for command, _ in calls if command[0] == "uv"]
        self.assertEqual(len(uv_commands), 2)
        self.assertTrue(all("--offline" in command for command in uv_commands))
        self.assertIn("PASS offline uv.lock validation", emitted)
        self.assertIn(
            "PASS offline backend dependency set for Python 3.11",
            emitted,
        )
        called_services = {command[0] for command, _ in calls}
        service_names = {"mongod", "node", "uvicorn"}
        self.assertTrue(called_services.isdisjoint(service_names))

    def test_missing_artifacts_produce_actionable_diagnostic(self):
        missing = CompletedProcess(
            ["uv", "run"],
            1,
            "error: fastapi==0.140.0 needs to be downloaded from a registry",
            "network disabled",
        )
        runner, calls = self.make_runner(dependency_result=missing)
        cache_path = self.root / "custom-uv-cache"

        with self.assertRaises(preflight.PreflightError) as raised:
            preflight.run_preflight(
                self.root,
                [self.python_dir],
                runner=runner,
                env={"UV_CACHE_DIR": str(cache_path)},
                emit=lambda _: None,
            )

        diagnostic = str(raised.exception)
        self.assertIn("Python 3.11", diagnostic)
        self.assertIn("Compatible artifacts or registry metadata", diagnostic)
        self.assertIn(str(cache_path), diagnostic)
        self.assertIn("this check never downloads packages", diagnostic)
        self.assertIn("fastapi==0.140.0", diagnostic)
        uv_commands = [command for command, _ in calls if command[0] == "uv"]
        self.assertTrue(all("--offline" in command for command in uv_commands))

    def test_stale_lock_fails_before_interpreter_or_service_checks(self):
        stale = CompletedProcess(
            ["uv", "lock"],
            1,
            "lock is out of date",
            "",
        )
        runner, calls = self.make_runner(lock_result=stale)

        with self.assertRaises(preflight.PreflightError) as raised:
            preflight.run_preflight(
                self.root,
                [self.python_dir],
                runner=runner,
            )

        self.assertIn(
            "uv.lock must match pyproject.toml",
            str(raised.exception),
        )
        self.assertIn("lock is out of date", str(raised.exception))
        self.assertEqual(len(calls), 1)

    def test_unsupported_python_fails_before_dependency_resolution(self):
        runner, calls = self.make_runner(python_version="3.14")

        with self.assertRaises(preflight.PreflightError) as raised:
            preflight.run_preflight(
                self.root,
                [self.python_dir],
                runner=runner,
            )

        self.assertIn(
            "Python 3.14 is outside the declared backend support range",
            str(raised.exception),
        )
        uv_commands = [command for command, _ in calls if command[0] == "uv"]
        self.assertEqual(len(uv_commands), 1)

    def test_discovery_preserves_the_workspace_python_symlink(self):
        self.python.unlink()
        target = self.python_dir / "python3.11"
        target.write_text("# test interpreter target\n", encoding="utf-8")
        target.chmod(0o755)
        self.python.symlink_to(target.name)

        def runner(command, **kwargs):
            return CompletedProcess(command, 0, "3.11\n", "")

        interpreters = preflight.discover_interpreters(
            [self.python_dir],
            runner,
        )

        self.assertEqual(len(interpreters), 1)
        self.assertEqual(interpreters[0].path, self.python.absolute())
        self.assertNotEqual(interpreters[0].path, self.python.resolve())

    def test_open_ended_python_range_is_rejected(self):
        (self.root / "pyproject.toml").write_text(
            '[project]\nrequires-python = ">=3.11"\n',
            encoding="utf-8",
        )

        with self.assertRaises(preflight.PreflightError) as raised:
            preflight.load_python_support_range(self.root)

        self.assertIn("explicit Python minor range", str(raised.exception))

    def test_requirements_comment_must_match_project_range(self):
        (self.root / "backend" / "requirements.txt").write_text(
            "# Supported Python range: >=3.11,<3.13\nfastapi==0.140.0\n",
            encoding="utf-8",
        )

        with self.assertRaises(preflight.PreflightError) as raised:
            preflight.load_python_support_range(self.root)

        self.assertIn("must match pyproject.toml", str(raised.exception))


if __name__ == "__main__":
    unittest.main()
