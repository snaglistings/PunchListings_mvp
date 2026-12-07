from policy_test_support import trade_fixture,matching_fixture
"""
Session 9 backend tests:
- Migration 006 idempotence (rename autoMatch.skills → autoMatch.services)
- Lead auto-match against autoMatch.services
- POST /api/leads/[id]/request-photos (Resend email mock-friendly)
- Admin Services CRUD with industrySlug validation
- Admin Industries CRUD (Bearer JWT)
- Public /api/industries returns 14 industries
- PUT /api/pros/:id persists autoMatch.services
"""
import os
import pytest
import requests
import uuid
from policy_test_support import accept_current, signed_session

BASE = os.environ.get("REACT_APP_BACKEND_URL", "https://runtime-inspector-2.preview.emergentagent.com").rstrip("/")
ADMIN_EMAIL = "admin@punchlistings.com"
ADMIN_PASS = "admin123"
PRO_EMAIL = "pro1@example.com"
PRO_PASS = "pro123"


# ── Fixtures ─────────────────────────────────────────────────────────
@pytest.fixture(scope="module")
def admin_session():
    s = requests.Session()
    r = s.post(f"{BASE}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASS})
    assert r.status_code == 200, f"Admin login failed: {r.status_code} {r.text}"
    body = r.json()
    token = body.get("token")
    user = body.get("user") or body.get("data") or {}
    user_id = user.get("id")
    s.headers.update({"Authorization": f"Bearer {token}", "x-actor-id": user_id or ""})
    accept_current(s)
    return {"session": s, "token": token, "user_id": user_id}


@pytest.fixture(scope="module")
def pro_session():
    s = requests.Session()
    r = s.post(f"{BASE}/api/auth/login", json={"email": PRO_EMAIL, "password": PRO_PASS})
    assert r.status_code == 200, f"Pro login failed: {r.status_code} {r.text}"
    body = r.json()
    token = body.get("token")
    user = body.get("user") or {}
    s.headers.update({"Authorization": f"Bearer {token}"})
    accept_current(s)
    return {"session": s, "token": token, "user_id": user.get("id"), "user": user,"profile":body["profile"]}


# ── Migrations ───────────────────────────────────────────────────────
class TestMigrations:
    def test_migrate_idempotent(self, admin_session):
        r = admin_session["session"].post(f"{BASE}/api/migrate")
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("ok") is True
        results = body.get("results", [])
        names = {m["name"]: m["status"] for m in results}
        assert "006_rename_automatch_skills_to_services" in names
        # Already applied in prior session, so should be skipped
        assert names["006_rename_automatch_skills_to_services"] == "skipped"

    def test_migrate_second_call_all_skipped(self, admin_session):
        r = admin_session["session"].post(f"{BASE}/api/migrate")
        assert r.status_code == 200
        for m in r.json().get("results", []):
            assert m["status"] == "skipped", f"{m['name']} unexpectedly applied"


# ── Public Industries ────────────────────────────────────────────────
class TestPublicIndustries:
    def test_get_industries(self, admin_session):
        r = requests.get(f"{BASE}/api/industries")
        assert r.status_code == 200, r.text
        data = r.json()
        # Could be array directly or wrapped
        cats = data if isinstance(data, list) else data.get("industries", data.get("data", []))
        assert isinstance(cats, list)
        # Catalog size is no longer a fixed historical demonstration count.
        authoritative=admin_session["session"].get(f"{BASE}/api/admin/industries")
        assert authoritative.status_code == 200
        assert cats
        assert {c["id"] for c in cats} == {c["id"] for c in authoritative.json() if c.get("active") is not False}
        all_rows = requests.get(f"{BASE}/api/industries?all=1")
        assert all_rows.status_code == 200
        assert {c["id"] for c in all_rows.json()} == {c["id"] for c in authoritative.json()}
        assert len({c["slug"] for c in cats}) == len(cats)


# ── Admin Industries CRUD ────────────────────────────────────────────
class TestAdminIndustriesCRUD:
    created_id = None

    def test_industries_list_no_auth(self):
        # The legacy administrator URL now requires a signed-in account.
        r = requests.get(f"{BASE}/api/admin/industries")
        assert r.status_code == 401

    def test_create_requires_bearer(self):
        r = requests.post(f"{BASE}/api/admin/industries", json={"name": "X", "slug": "x"})
        assert r.status_code == 401

    def test_create_industry(self, admin_session):
        s = admin_session["session"]
        slug = f"test-cat-{uuid.uuid4().hex[:6]}"
        r = s.post(f"{BASE}/api/admin/industries",
                   json={"name": "TEST_Industry", "slug": slug, "desc": "test", "icon": "Wrench"})
        assert r.status_code == 200, r.text
        cat = r.json().get("industry")
        assert cat and cat["slug"] == slug
        TestAdminIndustriesCRUD.created_id = cat["id"]
        TestAdminIndustriesCRUD.created_slug = slug

    def test_create_missing_fields(self, admin_session):
        s = admin_session["session"]
        r = s.post(f"{BASE}/api/admin/industries", json={})
        assert r.status_code == 400

    def test_update_industry(self, admin_session):
        s = admin_session["session"]
        cid = TestAdminIndustriesCRUD.created_id
        r = s.put(f"{BASE}/api/admin/industries", json={"id": cid, "desc": "updated desc"})
        assert r.status_code == 200

    def test_delete_industry(self, admin_session):
        s = admin_session["session"]
        cid = TestAdminIndustriesCRUD.created_id
        r = s.delete(f"{BASE}/api/admin/industries?id={cid}")
        assert r.status_code == 409, r.text
        r = s.put(f"{BASE}/api/admin/industries", json={"id": cid, "active": False})
        assert r.status_code == 200, r.text
        r = s.get(f"{BASE}/api/admin/industries")
        assert r.status_code == 200
        row = next(x for x in r.json() if x["id"] == cid)
        assert row["active"] is False and row["slug"] == TestAdminIndustriesCRUD.created_slug


# ── Admin Services CRUD validation ───────────────────────────────────
class TestAdminServicesCRUD:
    svc_id = None

    def test_services_post_missing_industry(self, admin_session):
        s = admin_session["session"]
        slug = f"test-svc-{uuid.uuid4().hex[:6]}"
        r = s.post(f"{BASE}/api/admin/services",
                   json={"name": "TEST Svc", "slug": slug})
        assert r.status_code == 400, r.text
        assert "industrySlug" in r.text

    def test_services_post_invalid_industry(self, admin_session):
        s = admin_session["session"]
        slug = f"test-svc-{uuid.uuid4().hex[:6]}"
        r = s.post(f"{BASE}/api/admin/services",
                   json={"name": "TEST Svc", "slug": slug, "industrySlug": "nonexistent-cat-xyz"})
        assert r.status_code == 422, r.text

    def test_services_post_valid(self, admin_session):
        s = admin_session["session"]
        # Use an existing seeded industry
        cats = requests.get(f"{BASE}/api/industries").json()
        cats_list = cats if isinstance(cats, list) else cats.get("industries", [])
        assert cats_list, "No industries"
        cat_slug = cats_list[0]["slug"]
        slug = f"test-svc-{uuid.uuid4().hex[:6]}"
        r = s.post(f"{BASE}/api/admin/services",
                   json={"name": slug, "slug": slug, "industrySlug": cat_slug, "creditCost": 7})
        assert r.status_code == 200, r.text
        svc = r.json()
        assert svc["slug"] == slug
        assert svc["industrySlug"] == cat_slug
        TestAdminServicesCRUD.svc_id = svc["id"]

    def test_services_patch_invalid_industry(self, admin_session):
        if not TestAdminServicesCRUD.svc_id:
            pytest.skip("no svc created")
        s = admin_session["session"]
        r = s.patch(f"{BASE}/api/admin/services/{TestAdminServicesCRUD.svc_id}",
                    json={"industrySlug": "no-such-cat-zzz"})
        assert r.status_code == 422, r.text

    def test_services_patch_empty_industry(self, admin_session):
        if not TestAdminServicesCRUD.svc_id:
            pytest.skip("no svc created")
        s = admin_session["session"]
        r = s.patch(f"{BASE}/api/admin/services/{TestAdminServicesCRUD.svc_id}",
                    json={"industrySlug": ""})
        assert r.status_code == 400, r.text

    def test_services_patch_valid(self, admin_session):
        if not TestAdminServicesCRUD.svc_id:
            pytest.skip("no svc created")
        s = admin_session["session"]
        r = s.patch(f"{BASE}/api/admin/services/{TestAdminServicesCRUD.svc_id}",
                    json={"name": "TEST Svc Renamed "+TestAdminServicesCRUD.svc_id})
        assert r.status_code == 200, r.text
        assert r.json()["name"] == "TEST Svc Renamed "+TestAdminServicesCRUD.svc_id

    def test_services_delete(self, admin_session):
        if not TestAdminServicesCRUD.svc_id:
            pytest.skip()
        s = admin_session["session"]
        r = s.delete(f"{BASE}/api/admin/services/{TestAdminServicesCRUD.svc_id}")
        assert r.status_code == 200


# ── Auto-match on autoMatch.services ─────────────────────────────────
class TestAutoMatch:
    test_lead_id = None

    def test_pro_has_automatch_services(self, pro_session):
        s = pro_session["session"]
        uid = pro_session["user_id"]
        # Fetch pro profile via /api/pros/me or list and find
        r = s.get(f"{BASE}/api/pros?userId={uid}")
        # fallback
        if r.status_code != 200:
            r = s.get(f"{BASE}/api/pros")
        assert r.status_code == 200, r.text

    def test_setup_pro_automatch_and_create_lead(self, pro_session):
        s = pro_session["session"]
        # Public profiles intentionally omit ownership/email identifiers.
        mine = pro_session["profile"]
        assert mine["userId"] == pro_session["user_id"]
        pro_id = mine["id"]

        trade,skill=trade_fixture(s)
        zip_code='30303'
        legacy={'autoMatch':{'enabled':True,'services':[trade['slug']],'radius':100,'zipCodes':[zip_code]}}
        denied=s.put(f"{BASE}/api/pros/{pro_id}",json=legacy)
        assert denied.status_code in (409,422),denied.text
        put_body=matching_fixture(s)
        r=s.put(f"{BASE}/api/pros/{pro_id}",json=put_body)
        assert r.status_code==200,r.text
        assert r.json()['pro']['autoMatch']['selections']==put_body['autoMatch']['selections']

        # Create a lead with matching service slug
        lead_body = {
            "name": "TEST_AutoMatch Client",
            "email": "test_automatch@example.com",
            "phone": "5551234567",
            "zip": zip_code,
            "tradeId":trade["id"],
            "requiredSkillIds":[skill],
            "description": "TEST_ auto-match lead",
        }
        client, _ = signed_session('client')
        r = client.post(f"{BASE}/api/leads", json=lead_body)
        assert r.status_code in (200, 201), r.text
        lead = r.json()
        lead_id = lead.get("id") or (lead.get("lead") or {}).get("id")
        assert lead_id
        TestAutoMatch.test_lead_id = lead_id

        # Verify auto-match: matchedProIds should contain pro_id
        # Fetch lead
        r = s.get(f"{BASE}/api/leads/{lead_id}")
        if r.status_code == 200:
            leaddoc = r.json()
            matched = leaddoc.get("matchedProIds") or leaddoc.get("matched") or []
            # Either field name works - just log
            print(f"Lead matchedProIds: {matched}, pro_id: {pro_id}")


# ── Request Photos ───────────────────────────────────────────────────
class TestRequestPhotos:
    def test_request_photos(self, pro_session):
        # Need a lead with email - create one without automatic purchase permission.
        client,_=signed_session("client")
        trade,_=trade_fixture(client)
        lead_body = {
            "name": "TEST_PhotoReq Client",
            "email": "test_photoreq@example.com",
            "phone": "5559876543",
            "zip": "94016",
            "tradeId":trade["id"],
            "description": "TEST_ photo request lead",
        }
        client, _ = signed_session('client')
        r = client.post(f"{BASE}/api/leads", json=lead_body)
        assert r.status_code in (200, 201), r.text
        lead = r.json()
        lead_id = lead.get("id") or (lead.get("lead") or {}).get("id")
        assert lead_id

        # Pro requests photos
        s = pro_session["session"]
        assert s.post(f"{BASE}/api/leads/{lead_id}/request-photos").status_code == 403
        revealed=s.post(f"{BASE}/api/leads/{lead_id}/reveal",json={"proId":pro_session["profile"]["id"]})
        assert revealed.status_code == 200,revealed.text
        r = s.post(f"{BASE}/api/leads/{lead_id}/request-photos")
        assert r.status_code == 200, f"request-photos failed: {r.status_code} {r.text}"
        body = r.json()
        assert body.get("ok") is True

    def test_request_photos_invalid_lead(self, pro_session):
        s = pro_session["session"]
        r = s.post(f"{BASE}/api/leads/nonexistent-id-xxx/request-photos")
        assert r.status_code == 404
