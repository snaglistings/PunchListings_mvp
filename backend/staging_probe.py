"""Read-only exact staging app-user probe. Never logs a URI or password."""
import asyncio
from urllib.parse import urlsplit
from database_config import runtime_database_config, verify_identity, verify_readiness


EXPECTED_TARGET = (
    'staging',
    'punchlistings_staging',
    'pl-staging-01.ygcv3mk.mongodb.net',
    'pl-staging-01-v1',
    'pl_staging_app',
)


def staging_config(env=None):
    """Resolve and strictly validate the candidate runtime configuration."""
    config = runtime_database_config(env)
    actual = (
        config.get('mode'),
        config.get('name'),
        config.get('host'),
        config.get('instance'),
        urlsplit(config.get('uri', '')).username,
    )
    if actual != EXPECTED_TARGET or not config.get('expectedManifestHash'):
        raise RuntimeError('Staging target refused')
    return config


def _motor_client_factory(uri, **options):
    # Keep Motor out of module imports so mocked tests cannot connect by accident.
    from motor.motor_asyncio import AsyncIOMotorClient
    return AsyncIOMotorClient(uri, **options)


async def run_probe(env=None, client_factory=None, emit=print):
    """Run explicit, read-only identity/readiness checks using an injected client."""
    client=None
    try:
        c=staging_config(env)
        factory=client_factory or _motor_client_factory
        client=factory(c['uri'],serverSelectionTimeoutMS=5000,connectTimeoutMS=5000,socketTimeoutMS=10000)
        db=client[c['name']]
        await db.command('ping')
        await verify_identity(db,c)
        emit('PASS native staging app-user ping and identity')
        denied=False
        try:
            await client['pl_permission_probe_unused'].list_collection_names()
        except Exception as exc:
            if getattr(exc,'code',None)==13:
                denied=True
            else:
                raise
        if not denied:
            raise RuntimeError('Cross-database access unexpectedly permitted')
        emit('PASS cross-database metadata permission denied')
        await verify_readiness(db,c)
        emit('PASS staging readiness indexes and settings')
        return 0
    except Exception as exc:
        code=getattr(exc,'code',None)
        emit('Staging probe failed or blocked:',type(exc).__name__,code if isinstance(code,int) else '')
        return 1
    finally:
        if client is not None:
            client.close()


async def main():
    return await run_probe()


if __name__=='__main__':
    raise SystemExit(asyncio.run(main()))
