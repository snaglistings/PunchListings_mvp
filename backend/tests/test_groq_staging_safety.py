import asyncio
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import groq_classification


class GroqStagingSafetyTests(unittest.TestCase):
    def test_staging_rejects_live_classification_even_with_approval_and_key(self):
        env = {
            'APP_ENV': 'staging',
            'GROQ_ENABLED': 'true',
            'GROQ_LIVE_APPROVED': 'true',
            'GROQ_API_KEY': 'fixture-only',
            'PunchListings-Staging-Groq': 'fixture-staging-only',
        }
        self.assertEqual(groq_classification.selected_api_key(env), 'fixture-staging-only')
        with self.assertRaisesRegex(groq_classification.ClassificationError, 'AI_NOT_CONFIGURED'):
            groq_classification.config(env)

    def test_staging_classify_rejects_before_database_or_provider(self):
        env = {
            'APP_ENV': 'staging',
            'GROQ_ENABLED': 'true',
            'GROQ_LIVE_APPROVED': 'true',
            'GROQ_API_KEY': 'fixture-only',
            'PunchListings-Staging-Groq': 'fixture-staging-only',
        }
        def forbidden(**kwargs):
            raise AssertionError('provider client must not be constructed')
        with self.assertRaisesRegex(groq_classification.ClassificationError, 'AI_NOT_CONFIGURED'):
            asyncio.run(groq_classification.classify(
                None,
                {'_id': 'fixture-account'},
                'fixture description',
                True,
                env=env,
                client_factory=forbidden,
            ))

    def test_production_still_requires_explicit_groq_approval(self):
        env = {
            'APP_ENV': 'production',
            'GROQ_ENABLED': 'false',
            'GROQ_LIVE_APPROVED': 'true',
            'GROQ_API_KEY': 'fixture-only',
        }
        with self.assertRaisesRegex(groq_classification.ClassificationError, 'AI_NOT_CONFIGURED'):
            groq_classification.config(env)
