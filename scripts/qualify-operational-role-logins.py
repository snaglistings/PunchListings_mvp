"""Exercise the three synthetic Atlas staging sessions using the primary loopback app."""
import http.client
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from http.cookies import SimpleCookie
from pathlib import Path


def main():
    expected = {'REPL_ID':'0ee9c730-da17-44f5-8a42-feee453ff93d','APP_ENV':'staging','DB_NAME':'punchlistings_staging','DB_EXPECTED_HOST':'pl-staging-01.ygcv3mk.mongodb.net','DB_INSTANCE_ID':'pl-staging-01-v1','TWILIO_MODE':'mock','SMS_LIVE_APPROVED':'false','STRIPE_ENABLE_CASHAPP':'0'}
    if any(os.getenv(k) != v for k, v in expected.items()):
        raise ValueError('target')
    revision = subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
    if revision != os.environ['PL_VERIFIED_RUNNING_REVISION']:
        raise ValueError('revision')
    digest = subprocess.check_output(['node','frontend/scripts/expected-staging-manifest.mjs'],text=True).strip()
    if digest != os.environ['DB_EXPECTED_MANIFEST_HASH']:
        raise ValueError('manifest')
    source = Path('frontend/lib/staging-fixtures.mjs').read_text()
    password = os.getenv('PL_SYNTHETIC_LOGIN_PASSWORD') or re.search(r'"([^"\n]+)" \(fixed salt\)',source).group(1)
    code = "import {buildStagingFixtures} from './frontend/lib/staging-fixtures.mjs';console.log(JSON.stringify(buildStagingFixtures().documents.users.map(({id,email,role})=>({id,email,role}))))"
    users = json.loads(subprocess.check_output(['node','--input-type=module','-e',code],text=True))
    if sorted(u['role'] for u in users) != ['admin','client','pro'] or any(not u['email'].endswith('@staging.invalid') for u in users):
        raise ValueError('fixture set')
    failed = False
    for u in users:
        conn = http.client.HTTPConnection('127.0.0.1',5000,timeout=30)
        try:
            conn.request('POST','/api/auth/login',json.dumps(dict(email=u['email'],role=u['role'],password=password)),{'Content-Type':'application/json'})
            login = conn.getresponse(); login.read(); cookies = SimpleCookie()
            for header,value in login.getheaders():
                if header.lower() == 'set-cookie': cookies.load(value)
            session_status = None; matched = False
            if login.status == 200 and 'pl_access_token' in cookies:
                conn.request('GET','/api/auth/me',headers={'Cookie':'pl_access_token='+cookies['pl_access_token'].value})
                session = conn.getresponse(); session_status = session.status
                actual = json.loads(session.read()).get('user') or {}
                matched = session_status == 200 and all(actual.get(k)==v for k,v in u.items())
            print(json.dumps(dict(at=datetime.now(timezone.utc).isoformat(),revision=revision,role=u['role'],login=login.status,session=session_status,identityMatched=matched)),flush=True)
            failed |= not matched
        finally:
            conn.close()
    return int(failed)

if __name__ == '__main__':
    try: sys.exit(main())
    except Exception as error:
        print('Qualification stopped:',type(error).__name__, file=sys.stderr); sys.exit(2)
