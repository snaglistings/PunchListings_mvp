import asyncio
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from staging_probe import run_probe, staging_config


MANIFEST = '765784a67bbe0800d5dd432e3c15eff761e247805d4e5caeab4e9125ee1cda5c'
ENV = {
    'APP_ENV': 'staging',
    'DB_NAME': 'punchlistings_staging',
    'DB_EXPECTED_HOST': 'pl-staging-01.ygcv3mk.mongodb.net',
    'DB_INSTANCE_ID': 'pl-staging-01-v1',
    'DB_EXPECTED_MANIFEST_HASH': MANIFEST,
    'MONGO_URL': 'mongodb+srv://pl_staging_app:dummy_password@pl-staging-01.ygcv3mk.mongodb.net/punchlistings_staging?retryWrites=true&w=majority&authSource=admin&tls=true',
    'TWILIO_MODE': 'mock',
    'SMS_LIVE_APPROVED': 'false',
    'STRIPE_ENABLE_CASHAPP': '0',
    'PunchListings-Staging-Groq': 'staging-groq-fixture-not-live',
    'GROQ_ENABLED': 'false',
    'GROQ_LIVE_APPROVED': 'false',
}


class PermissionDenied(Exception):
    code = 13


class Cursor:
    def __init__(self, rows):
        self.rows = rows

    def limit(self, count):
        return Cursor(self.rows[:count])

    async def to_list(self, length=None):
        return self.rows if length is None else self.rows[:length]


class Collection:
    def __init__(self, docs=None, indexes=None, rows=None):
        self.docs = docs or {}
        self.indexes = indexes or []
        self.rows = rows or []

    async def find_one(self, query, projection=None):
        return self.docs.get(query.get('_id'))

    def find(self, query, projection=None):
        return Cursor(self.rows)

    def list_indexes(self):
        return Cursor(self.indexes)


class FakeDatabase:
    def __init__(self):
        self.name = 'punchlistings_staging'
        self.infrastructure_checks = Collection({
            'environment': {
                'environment': 'staging',
                'database': self.name,
                'instance': 'pl-staging-01-v1',
            },
            'synthetic-readiness-v2': {
                'state': 'completed',
                'instance': 'pl-staging-01-v1',
                'planVersion': 1,
                'readinessVersion': 2,
                'fixtureSet': 'pl-staging-acceptance-v1',
                'manifestHash': MANIFEST,
            },
        })
        self.settings = Collection(rows=[{
            '_id': 'settings-global',
            'id': 'global',
            'synthetic': True,
            'provisioningId': 'pl-staging-acceptance-v1',
        }])
        self.collections = {
            'users': Collection(indexes=[{'unique': True, 'key': {'email': 1}}]),
            'credits_transactions': Collection(indexes=[{
                'unique': True,
                'key': {'stripeSessionId': 1},
                'partialFilterExpression': {'stripeSessionId': {'$type': 'string'}},
            }]),
        }

    async def command(self, command):
        assert command == 'ping'
        return {'ok': 1}

    def __getitem__(self, name):
        if name == 'infrastructure_checks':
            return self.infrastructure_checks
        if name == 'settings':
            return self.settings
        return self.collections[name]


class PermissionProbeDatabase:
    async def list_collection_names(self):
        raise PermissionDenied()


class FakeClient:
    def __init__(self):
        self.database = FakeDatabase()
        self.closed = False
        self.uri = None

    def __call__(self, uri, **options):
        self.uri = uri
        assert options['serverSelectionTimeoutMS'] == 5000
        return self

    def __getitem__(self, name):
        if name == 'punchlistings_staging':
            return self.database
        if name == 'pl_permission_probe_unused':
            return PermissionProbeDatabase()
        raise AssertionError('unexpected database name')

    def close(self):
        self.closed = True


def test_probe_uses_candidate_runtime_config_with_expected_manifest():
    config = staging_config(ENV)
    assert config['expectedManifestHash'] == MANIFEST
    assert config['name'] == 'punchlistings_staging'


def test_probe_runs_read_only_checks_with_mocked_client_only():
    client = FakeClient()
    output = []
    result = asyncio.run(run_probe(
        ENV,
        client_factory=client,
        emit=lambda *parts: output.append(' '.join(map(str, parts))),
    ))
    assert result == 0
    assert client.closed is True
    assert 'PASS native staging app-user ping and identity' in output
    assert 'PASS cross-database metadata permission denied' in output
    assert 'PASS staging readiness indexes and settings' in output


def test_wrong_target_is_rejected_before_client_factory():
    calls = []
    env = {**ENV, 'DB_EXPECTED_HOST': 'wrong.example.net'}
    result = asyncio.run(run_probe(
        env,
        client_factory=lambda *args, **kwargs: calls.append((args, kwargs)),
        emit=lambda *parts: None,
    ))
    assert result == 1
    assert calls == []


def test_mismatched_readiness_manifest_fails_without_mutations():
    client = FakeClient()
    client.database.infrastructure_checks.docs['synthetic-readiness-v2']['manifestHash'] = '0' * 64
    output = []
    result = asyncio.run(run_probe(
        ENV,
        client_factory=client,
        emit=lambda *parts: output.append(' '.join(map(str, parts))),
    ))
    assert result == 1
    assert client.closed is True
    assert any('Staging probe failed or blocked: RuntimeError' in line for line in output)


class StagingProbeRegressionTests(unittest.TestCase):
    def test_probe_uses_runtime_config_and_manifest(self):
        test_probe_uses_candidate_runtime_config_with_expected_manifest()

    def test_probe_only_uses_injected_mock_client(self):
        test_probe_runs_read_only_checks_with_mocked_client_only()

    def test_wrong_target_is_rejected_before_client_creation(self):
        test_wrong_target_is_rejected_before_client_factory()

    def test_manifest_mismatch_fails_without_mutations(self):
        test_mismatched_readiness_manifest_fails_without_mutations()
