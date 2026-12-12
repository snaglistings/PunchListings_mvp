"""Environment and readiness checks; no connection on import."""
import os
import re
from urllib.parse import urlsplit, parse_qsl, unquote
STAGING_READINESS_CLAIM_ID = 'synthetic-readiness-v5'
STAGING_READINESS_VERSION = 5
STAGING_PROVISIONING_ID = 'pl-staging-acceptance-v1'
PRODUCTION_READINESS_CLAIM_ID = 'production-readiness-v1'
PRODUCTION_READINESS_VERSION = 1
PROVIDERS = ('RESEND_API_KEY','STRIPE_API_KEY','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','TWILIO_AUTH_TOKEN','TWILIO_ACCOUNT_SID','OPENAI_API_KEY','GROQ_API_KEY','GOOGLE_AI_API_KEY','GOOGLE_PLACES_API_KEY','GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','GOOGLE_BUSINESS_CLIENT_ID','GOOGLE_BUSINESS_CLIENT_SECRET','GOOGLE_BUSINESS_TOKEN_ENCRYPTION_KEY','EMERGENT_LLM_KEY','LANDING_MEDIA_BUCKET_ID','PRODUCTION_LANDING_MEDIA_BUCKET_ID','NEXT_PUBLIC_STRIPE_PK','VAPID_PRIVATE_KEY')

def has_isolated_staging_groq_configuration(env):
    """Recognize the dedicated staging secret only while Groq is explicitly off."""
    key = env.get('PunchListings-Staging-Groq') or env.get('PunchListings_Staging_Groq')
    return bool(isinstance(key, str) and key.strip()) and env.get('GROQ_ENABLED') == 'false' and env.get('GROQ_LIVE_APPROVED') == 'false'

def database_config(env=None):
    env = os.environ if env is None else env
    def fail():
        raise RuntimeError('Database environment configuration refused')
    if env.get('PUNCHLISTINGS_BUILD') == '1' or env.get('NEXT_PHASE') == 'phase-production-build':
        fail()
    mode = env.get('APP_ENV') or ('development' if env.get('NODE_ENV') == 'development' else '')
    name, uri = env.get('DB_NAME'), env.get('MONGO_URL')
    if mode not in ('development','isolated','staging','production') or (env.get('NODE_ENV') == 'production' and mode == 'development') or not name or not uri:
        fail()
    if mode == 'development':
        if name not in ('punchlistings','punchlistings_dev') or uri not in ('mongodb://localhost:27017','mongodb://127.0.0.1:27017','mongodb://127.0.0.1:27017/'+name):
            fail()
        return dict(mode=mode,name=name,uri=uri,managed=False)
    staging_groq_safe = mode == 'staging' and has_isolated_staging_groq_configuration(env)
    if mode == 'staging' and not staging_groq_safe:
        fail()
    active_providers = tuple(k for k in PROVIDERS if not (staging_groq_safe and k == 'GROQ_API_KEY'))
    if mode != 'production' and (any(env.get(k) for k in active_providers) or env.get('STRIPE_ENABLE_CASHAPP') == '1' or env.get('TWILIO_MODE') != 'mock' or env.get('SMS_LIVE_APPROVED') != 'false'):
        fail()
    if mode == 'isolated':
        if env.get('CONFIRM_ISOLATED_STAGING') != 'true' or not re.fullmatch(r'policy_staging_[A-Za-z0-9_]+',name) or uri != 'mongodb://127.0.0.1:42491/'+name:
            fail()
        return dict(mode=mode,name=name,uri=uri,managed=False)
    if name != ('punchlistings_staging' if mode == 'staging' else 'punchlistings_prod'):
        fail()
    host, instance = env.get('DB_EXPECTED_HOST',''), env.get('DB_INSTANCE_ID','')
    try:
        url = urlsplit(uri)
        if url.scheme != 'mongodb+srv' or not re.fullmatch(r'([a-z0-9-]+\.)+mongodb\.net',host) or url.hostname != host or url.port or url.fragment or url.path != '/'+name or not url.username or not url.password or not re.fullmatch(r'pl-[a-z0-9-]{8,80}',instance):
            fail()
        if mode == 'staging' and unquote(url.username) != 'pl_staging_app':
            fail()
        pairs = parse_qsl(url.query,keep_blank_values=True,strict_parsing=True)
        allowed = {'retryWrites': lambda v:v=='true','w':lambda v:v=='majority','appName':lambda v:re.fullmatch(r'[a-zA-Z0-9_-]{1,60}',v),'authSource':lambda v:v=='admin','tls':lambda v:v=='true'}
        if (len(set(k.lower() for k,v in pairs)) != len(pairs)
                or any(k not in allowed or not allowed[k](v) for k,v in pairs)
                or dict(pairs).get('retryWrites') != 'true'
                or dict(pairs).get('w') != 'majority'
                or (mode == 'staging' and dict(pairs).get('authSource') != 'admin')):
            fail()
    except (ValueError, TypeError):
        fail()
    return dict(mode=mode,name=name,uri=uri,host=host,instance=instance,managed=True)

def assert_live_provider_allowed(provider, env=None):
    """Refuse credentialed external-provider calls from staging/isolated runtimes."""
    env = os.environ if env is None else env
    mode = env.get('APP_ENV') or ('development' if env.get('NODE_ENV') == 'development' else '')
    if mode not in ('development', 'production'):
        raise RuntimeError(f'{provider} provider operations are disabled in this environment')

async def verify_identity(db,c):
    if db.name != c['name']:
        raise RuntimeError('Database identity mismatch')
    if c['managed']:
        marker = await db.infrastructure_checks.find_one({'_id':'environment'},{'environment':1,'database':1,'instance':1})
        if not marker or any(marker.get(k)!=v for k,v in {'environment':c['mode'],'database':c['name'],'instance':c['instance']}.items()):
            raise RuntimeError('Database identity mismatch')

async def verify_readiness(db,c):
    await verify_identity(db,c)
    await db.command('ping')
    if c['mode'] == 'staging':
        claim = await db.infrastructure_checks.find_one(
            {'_id':STAGING_READINESS_CLAIM_ID},
            {'state':1,'instance':1,'planVersion':1,'readinessVersion':1,'fixtureSet':1,'manifestHash':1},
        )
        if (not claim or claim.get('state')!='completed' or claim.get('instance')!=c['instance']
                or claim.get('planVersion')!=1 or claim.get('readinessVersion')!=STAGING_READINESS_VERSION
                or claim.get('fixtureSet')!=STAGING_PROVISIONING_ID
                or not re.fullmatch(r'[a-f0-9]{64}', c.get('expectedManifestHash') or '')
                or claim.get('manifestHash')!=c['expectedManifestHash']):
            raise RuntimeError('Approved staging provisioning required')
    if c['mode'] == 'production':
        claim = await db.infrastructure_checks.find_one(
            {'_id':'production-readiness-v1'},
            {'state':1,'instance':1,'planVersion':1,'readinessVersion':1,'manifestHash':1},
        )
        if (not claim or claim.get('state')!='completed' or claim.get('instance')!=c['instance']
                or claim.get('planVersion')!=1 or claim.get('readinessVersion')!=1
                or claim.get('manifestHash')!=c.get('expectedManifestHash')):
            raise RuntimeError('Approved production provisioning required')
    settings = await db.settings.find({'id':'global'},{'_id':1,'synthetic':1,'provisioningId':1,'environment':1,'provisioningVersion':1}).limit(2).to_list(length=2)
    if len(settings)!=1:
        raise RuntimeError('Approved database provisioning required')
    if c['mode']=='staging' and (settings[0].get('synthetic') is not True or settings[0].get('provisioningId')!=STAGING_PROVISIONING_ID):
        raise RuntimeError('Approved staging settings fixture required')
    if c['mode']=='production' and (settings[0].get('synthetic') is not False or settings[0].get('environment')!='production' or settings[0].get('provisioningVersion')!=1):
        raise RuntimeError('Approved production settings required')
    for collection,key,partial in [('users','email',None),('credits_transactions','stripeSessionId',{'stripeSessionId':{'$type':'string'}})]:
        indexes = await db[collection].list_indexes().to_list(length=None)
        if not any(i.get('unique') is True and dict(i['key'])=={key:1} and not i.get('sparse') and i.get('partialFilterExpression')==partial for i in indexes):
            raise RuntimeError('Required database index not qualified')


def runtime_database_config(env=None):
    env = dict(os.environ if env is None else env)
    if not env.get('APP_ENV') and env.get('CONFIRM_ISOLATED_STAGING')=='true':
        env['APP_ENV']='isolated'
    c=database_config(env)
    if c['mode'] in ('staging','production'):
        digest=env.get('DB_EXPECTED_MANIFEST_HASH','')
        if not re.fullmatch(r'[a-f0-9]{64}',digest):
            raise RuntimeError(f'Expected {c["mode"]} manifest hash required')
        c['expectedManifestHash']=digest
    return c
