import os
import pathlib
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]

class StagingIsolationTests(unittest.TestCase):
    def test_requires_explicit_confirmation(self):
        env = dict(os.environ, CONFIRM_ISOLATED_STAGING="false")
        result = subprocess.run(["bash", str(ROOT/"scripts/run-policy-staging.sh")],env=env,capture_output=True,text=True,timeout=5)
        self.assertNotEqual(result.returncode,0)
        self.assertIn("CONFIRM_ISOLATED_STAGING=true",result.stderr)

    def test_rejects_non_staging_database(self):
        env = dict(os.environ, CONFIRM_ISOLATED_STAGING="true", POLICY_TEST_DB_NAME="punchlistings")
        result = subprocess.run(["bash", str(ROOT/"scripts/run-policy-staging.sh")],env=env,capture_output=True,text=True,timeout=5)
        self.assertNotEqual(result.returncode,0)
        self.assertIn("Refusing non-staging database",result.stderr)

    def test_launcher_uses_dedicated_environment_and_never_standard_supervisor(self):
        text=(ROOT/"scripts/run-policy-staging.sh").read_text()
        self.assertIn("env -i",text)
        self.assertIn("mongodb://127.0.0.1:42491/",text)
        self.assertIn("mktemp -d",text)
        self.assertIn("SMS_LIVE_APPROVED=false",text)
        self.assertNotIn('exec bash "$ROOT/start.sh"',text)

    def test_isolated_launchers_initialize_before_app_writers(self):
        for name, start in (("run-policy-staging.sh", '(cd "$ROOT/backend"; exec setsid'), ("run-isolated-rollback.sh", 'start_back "$ROOT"; start_front "$ROOT"; ready')):
            text=(ROOT/"scripts"/name).read_text()
            call='"${safe[@]}" node --experimental-default-type=module scripts/initialize-isolated-demo.mjs'
            self.assertEqual(text.count(call),1)
            self.assertLess(text.index(call),text.index(start))

    def test_local_isolated_http_runner_uses_explicit_module_mode(self):
        text=(ROOT/"scripts/run-local-isolated-http-tests.sh").read_text()
        call='"${SAFE_ENV[@]}" node --experimental-default-type=module scripts/initialize-isolated-demo.mjs'
        self.assertEqual(text.count(call),1)
