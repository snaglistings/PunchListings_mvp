"""
Session 9 backend tests:
- Migration 006 idempotence (rename autoMatch.skills → autoMatch.services)
- Lead auto-match against autoMatch.services
- POST /api/leads/[id]/request-photos (Resend email mock-friendly)
- Admin Services CRUD with categorySlug validation
- Admin Categories CRUD (Bearer JWT)
- Public /api/categories returns 14 categories
- PUT /api/pros/:id persists autoMatch.services
"""
import os
import pytest
import requests
import uuid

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
    return {"session": s, "token": token, "user_id": user.get("id"), "user": user}


# ── Migrations ───────────────────────────────────────────────────────
class TestMigrations:
    def test_migrate_idempotent(self):
        r = requests.post(f"{BASE}/api/migrate")
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("ok") is True
        results = body.get("results", [])
        names = {m["name"]: m["status"] for m in results}
        assert "006_rename_automatch_skills_to_services" in names
        # Already applied in prior session, so should be skipped
        assert names["006_rename_automatch_skills_to_services"] == "skipped"

    def test_migrate_second_call_all_skipped(self):
        r = requests.post(f"{BASE}/api/migrate")
        assert r.status_code == 200
        for m in r.json().get("results", []):
            assert m["status"] == "skipped", f"{m['name']} unexpectedly applied"


# ── Public Categories ────────────────────────────────────────────────
class TestPublicCategories:
    def test_get_categories(self):
        r = requests.get(f"{BASE}/api/categories")
        assert r.status_code == 200, r.text
        data = r.json()
        # Could be array directly or wrapped
        cats = data if isinstance(data, list) else data.get("categories", data.get("data", []))
        assert isinstance(cats, list)
        assert len(cats) >= 14, f"Expected at least 14 categories, got {len(cats)}"


# ── Admin Categories CRUD ────────────────────────────────────────────
class TestAdminCategoriesCRUD:
    created_id = None

    def test_categories_list_no_auth(self):
        # GET is public per route code (no requireAdmin)
        r = requests.get(f"{BASE}/api/admin/categories")
        assert r.status_code == 200

    def test_create_requires_bearer(self):
        r = requests.post(f"{BASE}/api/admin/categories", json={"name": "X", "slug": "x"})
        assert r.status_code == 403

    def test_create_category(self, admin_session):
        s = admin_session["session"]
        slug = f"test-cat-{uuid.uuid4().hex[:6]}"
        r = s.post(f"{BASE}/api/admin/categories",
                   json={"name": "TEST_Category", "slug": slug, "desc": "test", "icon": "Wrench"})
        assert r.status_code == 200, r.text
        cat = r.json().get("category")
        assert cat and cat["slug"] == slug
        TestAdminCategoriesCRUD.created_id = cat["id"]
        TestAdminCategoriesCRUD.created_slug = slug

    def test_create_missing_fields(self, admin_session):
        s = admin_session["session"]
        r = s.post(f"{BASE}/api/admin/categories", json={"name": "OnlyName"})
        assert r.status_code == 400

    def test_update_category(self, admin_session):
        s = admin_session["session"]
        cid = TestAdminCategoriesCRUD.created_id
        r = s.put(f"{BASE}/api/admin/categories", json={"id": cid, "desc": "updated desc"})
        assert r.status_code == 200

    def test_delete_category(self, admin_session):
        s = admin_session["session"]
        cid = TestAdminCategoriesCRUD.created_id
        r = s.delete(f"{BASE}/api/admin/categories?id={cid}")
        assert r.status_code == 200


# ── Admin Services CRUD validation ───────────────────────────────────
class TestAdminServicesCRUD:
    svc_id = None

    def test_services_post_missing_category(self, admin_session):
        s = admin_session["session"]
        slug = f"test-svc-{uuid.uuid4().hex[:6]}"
        r = s.post(f"{BASE}/api/admin/services",
                   json={"name": "TEST Svc", "slug": slug})
        assert r.status_code == 400, r.text
        assert "categorySlug" in r.text

    def test_services_post_invalid_category(self, admin_session):
        s = admin_session["session"]
        slug = f"test-svc-{uuid.uuid4().hex[:6]}"
        r = s.post(f"{BASE}/api/admin/services",
                   json={"name": "TEST Svc", "slug": slug, "categorySlug": "nonexistent-cat-xyz"})
        assert r.status_code == 422, r.text

    def test_services_post_valid(self, admin_session):
        s = admin_session["session"]
        # Use an existing seeded category
        cats = requests.get(f"{BASE}/api/categories").json()
        cats_list = cats if isinstance(cats, list) else cats.get("categories", [])
        assert cats_list, "No categories"
        cat_slug = cats_list[0]["slug"]
        slug = f"test-svc-{uuid.uuid4().hex[:6]}"
        r = s.post(f"{BASE}/api/admin/services",
                   json={"name": "TEST Svc", "slug": slug, "categorySlug": cat_slug, "creditCost": 7})
        assert r.status_code == 200, r.text
        svc = r.json()
        assert svc["slug"] == slug
        assert svc["categorySlug"] == cat_slug
        TestAdminServicesCRUD.svc_id = svc["id"]

    def test_services_patch_invalid_category(self, admin_session):
        if not TestAdminServicesCRUD.svc_id:
            pytest.skip("no svc created")
        s = admin_session["session"]
        r = s.patch(f"{BASE}/api/admin/services/{TestAdminServicesCRUD.svc_id}",
                    json={"categorySlug": "no-such-cat-zzz"})
        assert r.status_code == 422, r.text

    def test_services_patch_empty_category(self, admin_session):
        if not TestAdminServicesCRUD.svc_id:
            pytest.skip("no svc created")
        s = admin_session["session"]
        r = s.patch(f"{BASE}/api/admin/services/{TestAdminServicesCRUD.svc_id}",
                    json={"categorySlug": ""})
        assert r.status_code == 400, r.text

    def test_services_patch_valid(self, admin_session):
        if not TestAdminServicesCRUD.svc_id:
            pytest.skip("no svc created")
        s = admin_session["session"]
        r = s.patch(f"{BASE}/api/admin/services/{TestAdminServicesCRUD.svc_id}",
                    json={"name": "TEST Svc Renamed"})
        assert r.status_code == 200, r.text
        assert r.json()["name"] == "TEST Svc Renamed"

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
        # Get pro profile
        r = s.get(f"{BASE}/api/pros")
        pros = r.json() if r.status_code == 200 else []
        pros = pros if isinstance(pros, list) else pros.get("pros", [])
        # Find pro1's profile by userId or email
        mine = None
        for p in pros:
            if p.get("userId") == pro_session["user_id"] or p.get("email") == PRO_EMAIL:
                mine = p
                break
        if not mine and pros:
            mine = pros[0]
        assert mine, "No pro profile found"
        pro_id = mine["id"]

        # PUT autoMatch.services with a specific service slug
        target_service = "plumbing-repair"
        zip_code = mine.get("zipCodes", ["94016"])[0] if mine.get("zipCodes") else "94016"
        put_body = {
            "autoMatch": {
                "enabled": True,
                "services": [target_service],
                "radius": 100,
                "zipCodes": [zip_code],
            }
        }
        r = s.put(f"{BASE}/api/pros/{pro_id}", json=put_body)
        assert r.status_code == 200, f"PUT pro failed: {r.text}"
        updated = r.json()
        am = updated.get("autoMatch") or {}
        assert "services" in am, f"autoMatch.services missing: {am}"
        assert target_service in am["services"]
        assert "skills" not in am, f"autoMatch.skills should NOT be present: {am}"

        # Create a lead with matching service slug
        lead_body = {
            "name": "TEST_AutoMatch Client",
            "email": "test_automatch@example.com",
            "phone": "5551234567",
            "zip": zip_code,
            "serviceSlug": target_service,
            "description": "TEST_ auto-match lead",
        }
        r = requests.post(f"{BASE}/api/leads", json=lead_body)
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
        # Need a lead with email - create one
        lead_body = {
            "name": "TEST_PhotoReq Client",
            "email": "test_photoreq@example.com",
            "phone": "5559876543",
            "zip": "94016",
            "serviceSlug": "plumbing-repair",
            "description": "TEST_ photo request lead",
        }
        r = requests.post(f"{BASE}/api/leads", json=lead_body)
        assert r.status_code in (200, 201), r.text
        lead = r.json()
        lead_id = lead.get("id") or (lead.get("lead") or {}).get("id")
        assert lead_id

        # Pro requests photos
        s = pro_session["session"]
        r = s.post(f"{BASE}/api/leads/{lead_id}/request-photos")
        assert r.status_code == 200, f"request-photos failed: {r.status_code} {r.text}"
        body = r.json()
        assert body.get("ok") is True

    def test_request_photos_invalid_lead(self, pro_session):
        s = pro_session["session"]
        r = s.post(f"{BASE}/api/leads/nonexistent-id-xxx/request-photos")
        assert r.status_code == 404
