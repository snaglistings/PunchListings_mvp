"""Read-only exact staging app-user probe. Never logs a URI or password."""
import asyncio
from urllib.parse import urlsplit
from motor.motor_asyncio import AsyncIOMotorClient
from database_config import database_config, verify_identity, verify_readiness

async def main():
    client=None
    try:
        c=database_config()
        if (c['mode'],c['name'],c.get('host'),c.get('instance'),urlsplit(c['uri']).username)!=('staging','punchlistings_staging','pl-staging-01.ygcv3mk.mongodb.net','pl-staging-01-v1','pl_staging_app'):
            raise RuntimeError('Staging target refused')
        client=AsyncIOMotorClient(c['uri'],serverSelectionTimeoutMS=5000,connectTimeoutMS=5000,socketTimeoutMS=10000)
        db=client[c['name']]
        await db.command('ping')
        await verify_identity(db,c)
        print('PASS native staging app-user ping and identity')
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
        print('PASS cross-database metadata permission denied')
        await verify_readiness(db,c)
        print('PASS staging readiness indexes and settings')
        return 0
    except Exception as exc:
        code=getattr(exc,'code',None)
        print('Staging probe failed or blocked:',type(exc).__name__,code if isinstance(code,int) else '')
        return 1
    finally:
        if client is not None:
            client.close()

if __name__=='__main__':
    raise SystemExit(asyncio.run(main()))
