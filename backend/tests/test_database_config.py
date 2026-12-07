import json
import asyncio
import re
from pathlib import Path
import unittest
from database_config import (
    STAGING_PROVISIONING_ID,
    STAGING_READINESS_CLAIM_ID,
    STAGING_READINESS_VERSION,
    assert_live_provider_allowed,
    database_config,
    verify_readiness,
    runtime_database_config,
)

class Cursor:
    def __init__(self, rows):
        self.rows=list(rows)
    def limit(self, count):
        return Cursor(self.rows[:count])
    async def to_list(self, length=None):
        return self.rows if length is None else self.rows[:length]

class Collection:
    def __init__(self, docs=None, indexes=None):
        self.docs=docs or {}
        self.indexes=indexes or []
    async def find_one(self, query, projection=None):
        return self.docs.get(query.get('_id'))
    def find(self, query, projection=None):
        return Cursor([{'_id':'settings-global','id':'global','synthetic':True,'provisioningId':STAGING_PROVISIONING_ID}])
    def list_indexes(self):
        return Cursor(self.indexes)

class StagingDatabase:
    def __init__(self, name, claim_id=STAGING_READINESS_CLAIM_ID):
        self.name=name
        self.infrastructure_checks=Collection({
            'environment':{'environment':'staging','database':name,'instance':'pl-staging-fixture'},
            claim_id:{'state':'completed','instance':'pl-staging-fixture','planVersion':1,
                      'readinessVersion':STAGING_READINESS_VERSION,'fixtureSet':STAGING_PROVISIONING_ID,
                      'manifestHash':'a'*64},
        })
        self.settings=Collection()
        self.collections={
            'users':Collection(indexes=[{'unique':True,'key':{'email':1}}]),
            'credits_transactions':Collection(indexes=[{'unique':True,'key':{'stripeSessionId':1},
                'partialFilterExpression':{'stripeSessionId':{'$type':'string'}}}]),
        }
    async def command(self, _command):
        return {'ok':1}
    def __getitem__(self, name):
        return self.collections[name]

class ConfigParity(unittest.TestCase):
    def test_shared_cases(self):
        cases=json.loads((Path(__file__).resolve().parents[2]/'frontend/tests/database-config-cases.json').read_text())
        for case in cases:
            with self.subTest(case=case['label']):
                if case['valid']:
                    self.assertIsNotNone(database_config(case['env']))
                else:
                    with self.assertRaises(RuntimeError):
                        database_config(case['env'])

    def test_frontend_and_backend_readiness_versions_match(self):
        source=(Path(__file__).resolve().parents[2]/'frontend/lib/staging-schema.mjs').read_text()
        self.assertEqual(re.search(r"STAGING_READINESS_CLAIM_ID\s*=\s*'([^']+)'",source).group(1),STAGING_READINESS_CLAIM_ID)
        self.assertEqual(int(re.search(r'STAGING_READINESS_VERSION\s*=\s*(\d+)',source).group(1)),STAGING_READINESS_VERSION)
        self.assertEqual(re.search(r"STAGING_PROVISIONING_ID\s*=\s*'([^']+)'",source).group(1),STAGING_PROVISIONING_ID)

    def test_backend_readiness_accepts_only_completed_current_claim_and_fixtures(self):
        case=json.loads((Path(__file__).resolve().parents[2]/'frontend/tests/database-config-cases.json').read_text())[0]
        config=runtime_database_config({**case['env'],'DB_EXPECTED_MANIFEST_HASH':'a'*64})
        asyncio.run(verify_readiness(StagingDatabase(config['name']),config))

    def test_backend_readiness_rejects_legacy_claim_version(self):
        case=json.loads((Path(__file__).resolve().parents[2]/'frontend/tests/database-config-cases.json').read_text())[0]
        config=runtime_database_config({**case['env'],'DB_EXPECTED_MANIFEST_HASH':'a'*64})
        db=StagingDatabase(config['name'],claim_id='synthetic-readiness-v1')
        with self.assertRaisesRegex(RuntimeError,'Approved staging provisioning required'):
            asyncio.run(verify_readiness(db,config))

    def test_backend_rejects_wrong_or_missing_manifest(self):
        case=json.loads((Path(__file__).resolve().parents[2]/'frontend/tests/database-config-cases.json').read_text())[0]
        with self.assertRaises(RuntimeError):
            runtime_database_config(case['env'])
        c=runtime_database_config({**case['env'],'DB_EXPECTED_MANIFEST_HASH':'b'*64})
        with self.assertRaisesRegex(RuntimeError,'Approved staging provisioning required'):
            asyncio.run(verify_readiness(StagingDatabase(c['name']),c))

    def test_live_provider_operations_are_denied_in_staging_and_isolated(self):
        for mode in ('staging','isolated'):
            with self.subTest(mode=mode):
                with self.assertRaisesRegex(RuntimeError,'disabled'):
                    assert_live_provider_allowed('Stripe',{'APP_ENV':mode})
        assert_live_provider_allowed('Stripe',{'APP_ENV':'development'})

if __name__=='__main__':
    unittest.main()
