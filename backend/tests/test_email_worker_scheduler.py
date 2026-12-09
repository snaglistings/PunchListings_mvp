import asyncio
import json
import sys
import unittest
from pathlib import Path
import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from email_worker_scheduler import (
    EMAIL_WORKER_PATHS,
    dispatch_email_workers,
    email_worker_scheduler_authorized,
)


class EmailWorkerSchedulerTests(unittest.TestCase):
    def test_authorization_fails_closed_in_staging_or_missing_flags(self):
        secret = 's' * 40
        self.assertFalse(email_worker_scheduler_authorized({
            'APP_ENV': 'staging',
            'EMAIL_WORKER_SCHEDULER_ENABLED': 'true',
            'EMAIL_PROVIDER_ENABLED': 'true',
            'EMAIL_SCHEDULER_SECRET': secret,
        }))
        self.assertFalse(email_worker_scheduler_authorized({
            'APP_ENV': 'production',
            'EMAIL_WORKER_SCHEDULER_ENABLED': 'false',
            'EMAIL_WORKER_SCHEDULER_QUALIFIED': 'true',
            'EMAIL_PROVIDER_ENABLED': 'true',
            'EMAIL_SCHEDULER_SECRET': secret,
        }))
        self.assertFalse(email_worker_scheduler_authorized({
            'APP_ENV': 'production',
            'EMAIL_WORKER_SCHEDULER_ENABLED': 'true',
            'EMAIL_WORKER_SCHEDULER_QUALIFIED': 'false',
            'EMAIL_PROVIDER_ENABLED': 'true',
            'EMAIL_SCHEDULER_SECRET': secret,
        }))
        self.assertFalse(email_worker_scheduler_authorized({
            'APP_ENV': 'production',
            'EMAIL_WORKER_SCHEDULER_ENABLED': 'true',
            'EMAIL_WORKER_SCHEDULER_QUALIFIED': 'true',
            'EMAIL_PROVIDER_ENABLED': 'false',
            'EMAIL_SCHEDULER_SECRET': secret,
        }))
        self.assertFalse(email_worker_scheduler_authorized({
            'APP_ENV': 'production',
            'EMAIL_WORKER_SCHEDULER_ENABLED': 'true',
            'EMAIL_WORKER_SCHEDULER_QUALIFIED': 'true',
            'EMAIL_PROVIDER_ENABLED': 'true',
            'EMAIL_SCHEDULER_SECRET': 'too-short',
        }))
        self.assertTrue(email_worker_scheduler_authorized({
            'APP_ENV': 'production',
            'EMAIL_WORKER_SCHEDULER_ENABLED': 'true',
            'EMAIL_WORKER_SCHEDULER_QUALIFIED': 'true',
            'EMAIL_PROVIDER_ENABLED': 'true',
            'EMAIL_SCHEDULER_SECRET': secret,
        }))

    def test_dispatch_calls_all_eight_workers_with_bearer_and_isolates_failures(self):
        secret = 'test-scheduler-secret-must-be-at-least-32-chars'
        env = {
            'APP_ENV': 'isolated',
            'EMAIL_WORKER_SCHEDULER_ENABLED': 'true',
            'EMAIL_WORKER_SCHEDULER_QUALIFIED': 'true',
            'EMAIL_WORKER_SCHEDULER_TEST_MODE': 'mock-transport',
            'EMAIL_PROVIDER_ENABLED': 'true',
            'EMAIL_SCHEDULER_SECRET': secret,
        }
        seen = []

        def handler(request: httpx.Request) -> httpx.Response:
            self.assertEqual(request.method, 'POST')
            self.assertEqual(request.headers.get('authorization'), f'Bearer {secret}')
            seen.append(request.url.path)
            if request.url.path == '/api/internal/dispute-email-worker':
                return httpx.Response(500, json={'error': 'simulated failure'})
            if request.url.path == '/api/internal/quote-email-worker':
                raise httpx.ReadTimeout('simulated timeout')
            if request.url.path == '/api/internal/account-email-worker':
                return httpx.Response(200, json={'recorded': 0, 'processed': 0, 'disabled': True})
            return httpx.Response(200, json={'recorded': 2, 'processed': 1})

        summary = asyncio.run(dispatch_email_workers(env, transport=httpx.MockTransport(handler)))
        self.assertTrue(summary['authorized'])
        self.assertEqual(summary['attempted'], 8)
        self.assertEqual(len(seen), 8)
        self.assertEqual(tuple(seen), EMAIL_WORKER_PATHS)
        self.assertEqual(summary['succeeded'], 5)
        self.assertEqual(summary['disabled'], 1)
        self.assertEqual(summary['failed'], 2)
        # Never leak the scheduler secret into returned summaries
        self.assertNotIn(secret, json.dumps(summary))

    def test_unauthorized_dispatch_performs_zero_requests(self):
        called = False

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal called
            called = True
            return httpx.Response(200)

        summary = asyncio.run(dispatch_email_workers({'APP_ENV': 'staging'}, transport=httpx.MockTransport(handler)))
        self.assertFalse(summary['authorized'])
        self.assertEqual(summary['attempted'], 0)
        self.assertFalse(called)
