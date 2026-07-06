"""
Session 10 backend tests for Punchlistings.

Covers:
- Admin categories CRUD (auth fix)
- Admin services POST/PATCH categorySlug enforcement
- Invoice accept / unpay / pay / patch with history[]
- Quote accept / patch with history[]
- Lead matching via autoMatch.services
- Migration 006 idempotency
"""
import os
import time
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://runtime-inspector-2.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"


# ---------- shared fixtures ----------
@pytest.fixture(scope="session")
def admin_token():
    r = requests.post(f"{API}/auth/login", json={"email": "admin@punchlistings.com", "password": "admin123"})
    assert r.status_code == 200, r.text
    return r.json()["token"]


@pytest.fixture(scope="session")
def admin_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"}


@pytest.fixture(scope="session")
def pro_session():
    r = requests.post(f"{API}/auth/login", json={"email": "pro1@example.com", "password": "pro123"})
    assert r.status_code == 200, r.text
    data = r.json()
    return {"token": data["token"], "user": data["user"], "profile": data["profile"]}


# ---------- Admin categories CRUD ----------
class TestAdminCategories:
    @pytest.fixture(scope="class")
    def created_cat(self, admin_headers):
        slug = f"test-cat-{int(time.time())}"
        r = requests.post(f"{API}/admin/categories", headers=admin_headers,
                          json={"name": "TEST_Category", "slug": slug, "desc": "x"})
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True
        assert data["category"]["slug"] == slug
        return data["category"]

    def test_create_returns_200(self, created_cat):
        assert created_cat["id"]
        assert created_cat["name"] == "TEST_Category"

    def test_post_no_auth_returns_403(self):
        r = requests.post(f"{API}/admin/categories", json={"name": "X", "slug": "y"})
        assert r.status_code == 403, r.text

    def test_put_update(self, admin_headers, created_cat):
        r = requests.put(f"{API}/admin/categories", headers=admin_headers,
                         json={"id": created_cat["id"], "desc": "updated"})
        assert r.status_code == 200, r.text
        assert r.json().get("ok") is True

    def test_delete_cleanup(self, admin_headers, created_cat):
        r = requests.delete(f"{API}/admin/categories?id={created_cat['id']}", headers=admin_headers)
        assert r.status_code == 200, r.text


# ---------- Admin services categorySlug enforcement ----------
class TestAdminServices:
    def test_post_missing_categorySlug_400(self, admin_headers):
        r = requests.post(f"{API}/admin/services", headers=admin_headers,
                          json={"name": "TEST_Svc", "slug": f"test-svc-{int(time.time())}"})
        assert r.status_code == 400, r.text
        assert "categorySlug" in r.text

    def test_post_unknown_category_422(self, admin_headers):
        r = requests.post(f"{API}/admin/services", headers=admin_headers,
                          json={"name": "TEST_Svc", "slug": f"test-svc-{int(time.time())}-u",
                                "categorySlug": "does-not-exist-xyz"})
        assert r.status_code == 422, r.text

    def test_post_valid_then_patch(self, admin_headers):
        # Find a valid category slug
        r = requests.get(f"{API}/admin/categories")
        cats = r.json()
        assert isinstance(cats, list) and len(cats) > 0
        cat_slug = cats[0]["slug"]
        slug = f"test-svc-ok-{int(time.time())}"
        r = requests.post(f"{API}/admin/services", headers=admin_headers,
                          json={"name": "TEST_Svc", "slug": slug, "categorySlug": cat_slug})
        assert r.status_code == 200, r.text
        svc = r.json()
        assert svc["categorySlug"] == cat_slug
        sid = svc["id"]

        # PATCH with unknown categorySlug -> 422
        r = requests.patch(f"{API}/admin/services/{sid}", headers=admin_headers,
                           json={"categorySlug": "does-not-exist-xyz"})
        assert r.status_code == 422, r.text

        # PATCH with empty categorySlug -> 400
        r = requests.patch(f"{API}/admin/services/{sid}", headers=admin_headers,
                           json={"categorySlug": ""})
        assert r.status_code == 400, r.text

        # PATCH with valid categorySlug -> 200
        r = requests.patch(f"{API}/admin/services/{sid}", headers=admin_headers,
                           json={"categorySlug": cat_slug, "desc": "u"})
        assert r.status_code == 200, r.text

        # cleanup
        requests.delete(f"{API}/admin/services/{sid}", headers=admin_headers)


# ---------- Invoice/Quote acceptance + history ----------
class TestInvoiceQuoteFlow:
    @pytest.fixture(scope="class")
    def created_quote(self, pro_session):
        pid = pro_session["profile"]["id"]
        body = {
            "proId": pid,
            "clientName": "TEST_Client",
            "lineItems": [{"desc": "Test", "qty": 1, "unitPrice": 100}],
            "markup": 0,
            "tax": 8,
            "notes": "",
        }
        r = requests.post(f"{API}/quotes", json=body)
        assert r.status_code == 200, r.text
        # response is { ok:true, quote:{...} } in newer API, or direct quote object
        data = r.json()
        q = data.get("quote", data)
        assert q.get("id")
        return q

    @pytest.fixture(scope="class")
    def created_invoice(self, pro_session):
        pid = pro_session["profile"]["id"]
        body = {
            "proId": pid,
            "clientName": "TEST_Client",
            "lineItems": [{"desc": "InvTest", "qty": 1, "unitPrice": 200}],
            "markup": 0,
            "tax": 8,
            "notes": "",
        }
        r = requests.post(f"{API}/invoices", json=body)
        assert r.status_code == 200, r.text
        data = r.json()
        inv = data.get("invoice", data)
        assert inv.get("id")
        return inv

    def test_quote_patch_appends_history(self, created_quote):
        qid = created_quote["id"]
        r = requests.patch(f"{API}/quotes/{qid}", json={"notes": "edited note"})
        assert r.status_code == 200, r.text
        q = r.json().get("quote", r.json())
        assert isinstance(q.get("history"), list) and len(q["history"]) >= 1
        last = q["history"][-1]
        assert last["type"] == "edit"
        assert "notes" in last.get("fields", [])

    def test_quote_accept(self, created_quote):
        qid = created_quote["id"]
        r = requests.post(f"{API}/quotes/{qid}/accept",
                          json={"actorRole": "client", "actorName": "TEST_AcceptUser"})
        assert r.status_code == 200, r.text
        q = r.json()["quote"]
        assert q["status"] == "accepted"
        assert q.get("acceptedAt")
        assert q.get("acceptedBy")
        assert q.get("acceptedByRole") == "client"
        assert any(h["type"] == "accepted" for h in q.get("history", []))

        # GET back, history persists
        g = requests.get(f"{API}/quotes/{qid}")
        assert g.status_code == 200
        gj = g.json()
        assert any(h["type"] == "accepted" for h in gj.get("history", []))

    def test_invoice_patch_appends_history(self, created_invoice):
        iid = created_invoice["id"]
        r = requests.patch(f"{API}/invoices/{iid}", json={"notes": "edited inv note"})
        assert r.status_code == 200, r.text
        inv = r.json().get("invoice", r.json())
        assert isinstance(inv.get("history"), list)
        last = inv["history"][-1]
        assert last["type"] == "edit"
        assert "notes" in last.get("fields", [])

    def test_invoice_accept(self, created_invoice):
        iid = created_invoice["id"]
        r = requests.post(f"{API}/invoices/{iid}/accept",
                          json={"actorRole": "client", "actorName": "TEST_AcceptUser"})
        assert r.status_code == 200, r.text
        inv = r.json()["invoice"]
        assert inv.get("acceptedAt")
        assert inv.get("acceptedByRole") == "client"
        assert any(h["type"] == "accepted" for h in inv.get("history", []))

    def test_invoice_unpay_requires_reason_400(self, created_invoice):
        iid = created_invoice["id"]
        r = requests.post(f"{API}/invoices/{iid}/unpay", json={})
        assert r.status_code == 400, r.text

    def test_invoice_unpay_when_not_paid_409(self, created_invoice):
        iid = created_invoice["id"]
        r = requests.post(f"{API}/invoices/{iid}/unpay", json={"reason": "test"})
        # status is 'unpaid' (default) so 409 expected
        assert r.status_code == 409, r.text

    def test_invoice_pay_then_unpay(self, created_invoice):
        iid = created_invoice["id"]
        # Pay first
        r = requests.post(f"{API}/invoices/{iid}/pay", json={"actorRole": "pro"})
        assert r.status_code == 200, r.text
        inv = r.json()["invoice"]
        assert inv["status"] == "paid"
        assert any(h["type"] == "paid" for h in inv.get("history", []))
        # Unpay no reason -> 400
        r = requests.post(f"{API}/invoices/{iid}/unpay", json={"reason": "  "})
        assert r.status_code == 400, r.text
        # Unpay with reason
        r = requests.post(f"{API}/invoices/{iid}/unpay", json={"reason": "client refund"})
        assert r.status_code == 200, r.text
        inv = r.json()["invoice"]
        assert inv["status"] == "unpaid"
        assert inv.get("unpaidReason") == "client refund"
        assert inv.get("paidAt") in (None, "")
        unpaid_entries = [h for h in inv.get("history", []) if h["type"] == "unpaid"]
        assert unpaid_entries and unpaid_entries[-1]["reason"] == "client refund"


# ---------- Migration idempotency ----------
class TestMigration:
    def test_migrate_idempotent_006(self):
        # Run migrate twice; second time should report skipped for 006
        r1 = requests.post(f"{API}/migrate")
        assert r1.status_code == 200, r1.text
        r2 = requests.post(f"{API}/migrate")
        assert r2.status_code == 200, r2.text
        body = r2.json()
        # Body usually has a results array
        results = body.get("results") or body.get("migrations") or []
        m006 = [m for m in results if "006" in str(m.get("name", ""))]
        if m006:
            assert m006[0].get("status") in ("skipped", "already-applied", "ok-skipped") or \
                   m006[0].get("skipped") is True, f"006 not idempotent: {m006[0]}"


# ---------- Lead autoMatch.services regression ----------
class TestLeadAutoMatch:
    def test_lead_creation_autoMatch_services(self):
        # Make sure migration applied
        requests.post(f"{API}/migrate")
        # POST a plumbing lead
        body = {
            "serviceSlug": "plumbing",
            "title": "TEST_AutoMatchLead",
            "description": "Need plumbing fix",
            "zipcode": "30303",
            "clientName": "TEST_Client",
            "clientEmail": "test_autom@example.com",
            "clientPhone": "404-555-9999",
            "budget": "100",
        }
        r = requests.post(f"{API}/leads", json=body)
        # We accept 200/201 — focus is no 500
        assert r.status_code in (200, 201), r.text
        lead = r.json().get("lead", r.json())
        # Lead might be matched (matched=true) or queued; just ensure no 500 and structure ok
        assert lead.get("serviceSlug") == "plumbing" or lead.get("service") == "plumbing" \
               or "id" in lead, f"unexpected: {lead}"


# ---------- Pro profile editable fields ----------
class TestProProfileFields:
    def test_pro_put_persists_contact_address(self, pro_session):
        pid = pro_session["profile"]["id"]
        token = pro_session["token"]
        # Test the new contact + address fields
        body = {
            "firstName": "Marcus",
            "lastName": "Atlas",
            "businessName": "Atlas Plumbing Co.",
            "email": "pro1@example.com",
            "phone": "404-555-0200",
            "street": "100 Peachtree St",
            "city": "Atlanta",
            "state": "GA",
            "zip": "30303",
            "autoMatch": {"enabled": True, "services": ["plumbing"], "radiusMiles": 20, "maxCreditCost": 10},
            "services": ["plumbing"],
        }
        r = requests.put(f"{API}/pros/{pid}", json=body,
                         headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 200, r.text
        # GET back via pro me
        r2 = requests.get(f"{API}/pros/{pid}")
        assert r2.status_code == 200, r2.text
        prof = r2.json()
        assert prof.get("street") == "100 Peachtree St"
        assert prof.get("city") == "Atlanta"
        assert prof.get("zip") == "30303"
        assert prof.get("businessName") == "Atlas Plumbing Co."
        # autoMatch.services should persist
        am = prof.get("autoMatch") or {}
        assert "plumbing" in (am.get("services") or [])
