"""Explicit sessions for historical API regressions under current consent rules."""
import os
import requests

BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")


def accept_current(session):
    result = session.get(f"{BASE}/api/legal")
    assert result.status_code == 200, result.text
    policies = result.json()["policies"]
    result = session.post(f"{BASE}/api/legal", json={
        "agreements": {p["slug"]: p["version"] for p in policies}
    })
    assert result.status_code == 200, result.text


def signed_session(role):
    email, password = {
        "admin": ("admin@punchlistings.com", "admin123"),
        "pro": ("pro1@example.com", "pro123"),
        "client": ("client@example.com", "client123"),
    }[role]
    session = requests.Session()
    response = session.post(f"{BASE}/api/auth/login", json={"email":email,"password":password,"role":role})
    assert response.status_code == 200, response.text
    identity = response.json()
    session.headers.update({"Authorization": f'Bearer {identity["token"]}'})
    accept_current(session)
    return session, identity


def trade_fixture(session, kind='plumbing'):
    """Resolve actual catalog identity; never infer a skill or spend from a legacy slug."""
    response=session.get(f"{BASE}/api/trades")
    assert response.status_code==200,response.text
    names={'plumbing':'Plumbing & Pipefitting','electrical':'Electrical'}
    rows=[t for t in response.json() if t['name']==names[kind]]
    assert len(rows)==1 and rows[0]['skills'],rows
    t=rows[0]
    return t, t['skills'][0]['id']

def matching_fixture(session):
    q=[{'tradeId':t['id'],'skillIds':[s]} for t,s in [trade_fixture(session,'plumbing'),trade_fixture(session,'electrical')]]
    return {'qualifications':q,'autoMatch':{'enabled':True,'radiusMiles':100,'maxCreditCost':20,'selections':q}}
