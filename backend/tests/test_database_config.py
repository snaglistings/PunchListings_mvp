import json
import asyncio
import re
from pathlib import Path
import unittest
from database_config import (
    PRODUCTION_READINESS_CLAIM_ID,
    PRODUCTION_READINESS_VERSION,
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
    def __init__(self, docs=None, indexes=None, rows=None):
        self.docs=docs or {}
        self.indexes=indexes or []
        self.rows=rows if rows is not None else [{'_id':'settings-global','id':'global','synthetic':True,'provisioningId':STAGING_PROVISIONING_ID}]
    async def find_one(self, query, projection=None):
        return self.docs.get(query.get('_id'))
    def find(self, query, projection=None):
        return Cursor(self.rows)
    def list_indexes(self):
        return Cursor(self.indexes)

class StagingDatabase:
    def __init__(self, name, claim_id=STAGING_READINESS_CLAIM_ID, marker=None, settings_rows=None, users_indexes=None, credits_indexes=None):
        self.name=name
        self.infrastructure_checks=Collection({
            'environment':marker or {'environment':'staging','database':name,'instance':'pl-staging-fixture'},
            claim_id:{'state':'completed','instance':'pl-staging-fixture','planVersion':1,
                      'readinessVersion':STAGING_READINESS_VERSION,'fixtureSet':STAGING_PROVISIONING_ID,
                      'manifestHash':'a'*64},
        })
        self.settings=Collection(rows=settings_rows)
        self.collections={
            'users':Collection(indexes=users_indexes if users_indexes is not None else [{'unique':True,'key':{'email':1}}]),
            'credits_transactions':Collection(indexes=credits_indexes if credits_indexes is not None else [{'unique':True,'key':{'stripeSessionId':1},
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
        production=(Path(__file__).resolve().parents[2]/'frontend/lib/database-config.mjs').read_text()
        self.assertEqual(re.search(r"PRODUCTION_READINESS_CLAIM_ID\s*=\s*'([^']+)'",production).group(1),PRODUCTION_READINESS_CLAIM_ID)
        self.assertEqual(int(re.search(r'PRODUCTION_READINESS_VERSION\s*=\s*(\d+)',production).group(1)),PRODUCTION_READINESS_VERSION)

    def test_production_readiness_requires_exact_expected_manifest_claim_and_settings(self):
        env={
            'APP_ENV':'production','NODE_ENV':'production','DB_NAME':'punchlistings_prod',
            'DB_EXPECTED_HOST':'pl-prod-01.example.mongodb.net','DB_INSTANCE_ID':'pl-prod-01-v1',
            'MONGO_URL':'mongodb+srv://pl_prod_app:fixture@pl-prod-01.example.mongodb.net/punchlistings_prod?retryWrites=true&w=majority&tls=true',
            'DB_EXPECTED_MANIFEST_HASH':'a'*64,
        }
        config=runtime_database_config(env)
        database=StagingDatabase(config['name'],marker={
            'environment':'production','database':config['name'],'instance':config['instance'],
        })
        database.infrastructure_checks.docs[PRODUCTION_READINESS_CLAIM_ID]={
            'state':'completed','instance':config['instance'],'planVersion':1,
            'readinessVersion':PRODUCTION_READINESS_VERSION,'manifestHash':'a'*64,
        }
        database.settings.rows=[{
            '_id':'settings-global','id':'global','synthetic':False,
            'environment':'production','provisioningVersion':PRODUCTION_READINESS_VERSION,
        }]
        asyncio.run(verify_readiness(database,config))

        database.infrastructure_checks.docs[PRODUCTION_READINESS_CLAIM_ID]['manifestHash']='b'*64
        with self.assertRaisesRegex(RuntimeError,'Approved production provisioning required'):
            asyncio.run(verify_readiness(database,config))

        database.infrastructure_checks.docs[PRODUCTION_READINESS_CLAIM_ID]['manifestHash']='a'*64
        database.settings.rows[0]['synthetic']=True
        with self.assertRaisesRegex(RuntimeError,'Approved production settings required'):
            asyncio.run(verify_readiness(database,config))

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

    def test_backend_readiness_rejects_invalid_identity_and_missing_settings(self):
        case=json.loads((Path(__file__).resolve().parents[2]/'frontend/tests/database-config-cases.json').read_text())[0]
        config=runtime_database_config({**case['env'],'DB_EXPECTED_MANIFEST_HASH':'a'*64})
        wrong=StagingDatabase(config['name'],marker={'environment':'production','database':config['name'],'instance':'pl-staging-fixture'})
        with self.assertRaisesRegex(RuntimeError,'identity'):
            asyncio.run(verify_readiness(wrong,config))
        missing=StagingDatabase(config['name'],settings_rows=[])
        with self.assertRaisesRegex(RuntimeError,'Approved database provisioning required'):
            asyncio.run(verify_readiness(missing,config))

    def test_backend_readiness_rejects_missing_required_unique_indexes(self):
        case=json.loads((Path(__file__).resolve().parents[2]/'frontend/tests/database-config-cases.json').read_text())[0]
        config=runtime_database_config({**case['env'],'DB_EXPECTED_MANIFEST_HASH':'a'*64})
        missing_users=StagingDatabase(config['name'],users_indexes=[])
        with self.assertRaisesRegex(RuntimeError,'Required database index'):
            asyncio.run(verify_readiness(missing_users,config))
        missing_credits=StagingDatabase(config['name'],credits_indexes=[])
        with self.assertRaisesRegex(RuntimeError,'Required database index'):
            asyncio.run(verify_readiness(missing_credits,config))

    def test_live_provider_operations_are_denied_in_staging_and_isolated(self):
        for mode in ('staging','isolated'):
            with self.subTest(mode=mode):
                with self.assertRaisesRegex(RuntimeError,'disabled'):
                    assert_live_provider_allowed('Stripe',{'APP_ENV':mode})
        assert_live_provider_allowed('Stripe',{'APP_ENV':'development'})

    def test_staging_refuses_each_configured_live_provider_key_and_sms_approval(self):
        base=json.loads((Path(__file__).resolve().parents[2]/'frontend/tests/database-config-cases.json').read_text())[0]['env']
        underscore_alias={**base,'PunchListings_Staging_Groq':base['PunchListings-Staging-Groq']}
        underscore_alias.pop('PunchListings-Staging-Groq')
        self.assertEqual(database_config(underscore_alias)['mode'],'staging')
        provider_keys=(
            'RESEND_API_KEY','STRIPE_API_KEY','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET',
            'TWILIO_AUTH_TOKEN','TWILIO_ACCOUNT_SID','OPENAI_API_KEY','GROQ_API_KEY',
            'GOOGLE_AI_API_KEY','GOOGLE_PLACES_API_KEY','GOOGLE_OAUTH_CLIENT_ID',
            'GOOGLE_OAUTH_CLIENT_SECRET','GOOGLE_BUSINESS_CLIENT_ID',
            'GOOGLE_BUSINESS_CLIENT_SECRET','GOOGLE_BUSINESS_TOKEN_ENCRYPTION_KEY',
            'EMERGENT_LLM_KEY',
            'LANDING_MEDIA_BUCKET_ID','PRODUCTION_LANDING_MEDIA_BUCKET_ID','NEXT_PUBLIC_STRIPE_PK','VAPID_PRIVATE_KEY',
        )
        for key in provider_keys:
            with self.subTest(provider_key=key):
                override = {key:'fixture-only'}
                if key == 'GROQ_API_KEY':
                    override['GROQ_ENABLED'] = 'true'
                with self.assertRaises(RuntimeError):
                    database_config({**base,**override})
        with self.assertRaises(RuntimeError):
            database_config({**base,'PunchListings-Staging-Groq':'','GROQ_API_KEY':'fixture-only'})

    def test_staging_rejects_non_staging_database_user(self):
        base=json.loads((Path(__file__).resolve().parents[2]/'frontend/tests/database-config-cases.json').read_text())[0]['env']
        uri=base['MONGO_URL'].replace('pl_staging_app','other_user')
        with self.assertRaises(RuntimeError):
            database_config({**base,'MONGO_URL':uri})
        with self.assertRaises(RuntimeError):
            database_config({**base,'TWILIO_MODE':'live'})
        with self.assertRaises(RuntimeError):
            database_config({**base,'SMS_LIVE_APPROVED':'true'})

if __name__=='__main__':
    unittest.main()
