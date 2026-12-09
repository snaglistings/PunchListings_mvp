import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from production_runtime import resolve_cors_config, validate_production_runtime_config


class ProductionRuntimeTests(unittest.TestCase):
    def test_production_cors_refuses_wildcard_and_non_https(self):
        for bad in (
            '*',
            'https://punchlistings.com,*',
            'http://punchlistings.com',
            '',
            'https://user:pass@punchlistings.com',
            'https://punchlistings.com/',
            'https://punchlistings.com?',
            'https://punchlistings.com:99999',
        ):
            with self.assertRaises(RuntimeError):
                resolve_cors_config({'APP_ENV': 'production', 'CORS_ORIGINS': bad})

    def test_production_cors_accepts_explicit_https_origins(self):
        origins, creds = resolve_cors_config({
            'APP_ENV': 'production',
            'CORS_ORIGINS': 'https://punchlistings.com, https://www.punchlistings.com',
        })
        self.assertEqual(origins, ['https://punchlistings.com', 'https://www.punchlistings.com'])
        self.assertTrue(creds)

    def test_non_production_cors_preserves_existing_wildcard_behavior(self):
        origins, creds = resolve_cors_config({'APP_ENV': 'staging', 'CORS_ORIGINS': '*'})
        self.assertEqual(origins, ['*'])
        self.assertFalse(creds)

    def test_validate_production_runtime_config(self):
        good = {
            'APP_ENV': 'production',
            'NODE_ENV': 'production',
            'PUNCHLISTINGS_START_MODE': 'production',
            'JWT_SECRET': 'a' * 48,
            'APP_ORIGIN': 'https://punchlistings.com',
            'CORS_ORIGINS': 'https://punchlistings.com',
            'EMAIL_PROVIDER_ENABLED': 'false',
            'GROQ_ENABLED': 'false',
            'GROQ_LIVE_APPROVED': 'false',
            'TWILIO_MODE': 'mock',
            'SMS_LIVE_APPROVED': 'false',
        }
        summary = validate_production_runtime_config(good)
        self.assertEqual(summary['mode'], 'production')
        self.assertEqual(summary['corsOriginsCount'], 1)
        self.assertFalse(summary['groqEnabled'])
        self.assertFalse(summary['smsLiveApproved'])
        self.assertFalse(summary['schedulerAuthorized'])
        self.assertFalse(summary['paymentRecoveryAuthorized'])

        qualified = validate_production_runtime_config({
            **good,
            'PRODUCTION_SCHEDULER_ENABLED': 'true',
            'PRODUCTION_SCHEDULER_QUALIFIED': 'true',
            'PRODUCTION_PAYMENT_RECOVERY_ENABLED': 'true',
            'PRODUCTION_PAYMENT_RECOVERY_QUALIFIED': 'true',
        })
        self.assertTrue(qualified['schedulerAuthorized'])
        self.assertTrue(qualified['paymentRecoveryAuthorized'])

        for override in (
            {'PUNCHLISTINGS_START_MODE': 'development'},
            {'NODE_ENV': 'development'},
            {'JWT_SECRET': 'short'},
            {'APP_ORIGIN': 'http://punchlistings.com'},
            {'CORS_ORIGINS': '*'},
        ):
            with self.assertRaises(RuntimeError):
                validate_production_runtime_config({**good, **override})
