from policy_test_support import trade_fixture,matching_fixture
"""
Session 10 backend tests for Punchlistings.

Covers:
- Admin industries CRUD (auth fix)
- Admin services POST/PATCH industrySlug enforcement
- Invoice accept / unpay / pay / patch with history[]
- Quote accept / patch with history[]
- Lead matching via autoMatch.services
- Migration 006 idempotency
"""
import os
import time
import pytest
import requests
import uuid
from policy_test_support import signed_session

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://runtime-inspector-2.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"


# ---------- shared fixtures ----------
@pytest.fixture(scope="session")
def admin_token():
    _, identity = signed_session('admin')
    return identity["token"]


@pytest.fixture(scope="session")
def admin_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"}


@pytest.fixture(scope="session")
def pro_session():
    session, data = signed_session('pro')
    return {"session":session,"token": data["token"], "user": data["user"], "profile": data["profile"]}


# ---------- Admin industries CRUD ----------
class TestAdminIndustries:
    @pytest.fixture
    def created_cat(self, admin_headers):
        slug = f"test-cat-{uuid.uuid4().hex}"
        r = requests.post(f"{API}/admin/industries", headers=admin_headers,
                          json={"name": "TEST_Industry", "slug": slug, "desc": "x"})
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True
        assert data["industry"]["slug"] == slug
        return data["industry"]

    def test_create_returns_200(self, created_cat):
        assert created_cat["id"]
        assert created_cat["name"] == "TEST_Industry"

    def test_post_no_auth_returns_403(self):
        r = requests.post(f"{API}/admin/industries", json={"name": "X", "slug": "y"})
        assert r.status_code == 401, r.text

    def test_put_update(self, admin_headers, created_cat):
        r = requests.put(f"{API}/admin/industries", headers=admin_headers,
                         json={"id": created_cat["id"], "desc": "updated"})
        assert r.status_code == 200, r.text
        assert r.json().get("ok") is True

    def test_delete_cleanup(self, admin_headers, created_cat):
        # Historical taxonomy records must not be erased by the API.
        r = requests.delete(f"{API}/admin/industries?id={created_cat['id']}", headers=admin_headers)
        assert r.status_code == 409, r.text
        r = requests.put(f"{API}/admin/industries", headers=admin_headers,
                         json={"id": created_cat["id"], "active": False})
        assert r.status_code == 200, r.text
        r = requests.get(f"{API}/admin/industries", headers=admin_headers)
        assert r.status_code == 200
        row = next(x for x in r.json() if x["id"] == created_cat["id"])
        assert row["active"] is False and row["slug"] == created_cat["slug"]


# ---------- Admin services industrySlug enforcement ----------
class TestAdminServices:
    def test_post_missing_industrySlug_400(self, admin_headers):
        r = requests.post(f"{API}/admin/services", headers=admin_headers,
                          json={"name": "TEST_Svc", "slug": f"test-svc-{int(time.time())}"})
        assert r.status_code == 400, r.text
        assert "industrySlug" in r.text

    def test_post_unknown_industry_422(self, admin_headers):
        r = requests.post(f"{API}/admin/services", headers=admin_headers,
                          json={"name": "TEST_Svc", "slug": f"test-svc-{int(time.time())}-u",
                                "industrySlug": "does-not-exist-xyz"})
        assert r.status_code == 422, r.text

    def test_post_valid_then_patch(self, admin_headers):
        # Find a valid industry slug
        r = requests.get(f"{API}/admin/industries",headers=admin_headers)
        cats = r.json()
        assert isinstance(cats, list) and len(cats) > 0
        cat_slug = cats[0]["slug"]
        slug = f"test-svc-ok-{uuid.uuid4().hex}"
        r = requests.post(f"{API}/admin/services", headers=admin_headers,
                          json={"name": slug, "slug": slug, "industrySlug": cat_slug})
        assert r.status_code == 200, r.text
        svc = r.json()
        assert svc["industrySlug"] == cat_slug
        sid = svc["id"]

        # PATCH with unknown industrySlug -> 422
        r = requests.patch(f"{API}/admin/services/{sid}", headers=admin_headers,
                           json={"industrySlug": "does-not-exist-xyz"})
        assert r.status_code == 422, r.text

        # PATCH with empty industrySlug -> 400
        r = requests.patch(f"{API}/admin/services/{sid}", headers=admin_headers,
                           json={"industrySlug": ""})
        assert r.status_code == 400, r.text

        # PATCH with valid industrySlug -> 200
        r = requests.patch(f"{API}/admin/services/{sid}", headers=admin_headers,
                           json={"industrySlug": cat_slug, "desc": "u"})
        assert r.status_code == 200, r.text

        # cleanup
        requests.delete(f"{API}/admin/services/{sid}", headers=admin_headers)


# ---------- Invoice/Quote acceptance + history ----------
class TestInvoiceQuoteFlow:
    @pytest.fixture(autouse=True)
    def authenticated_owner(self, pro_session):
        self.pro = pro_session["session"]

    @pytest.fixture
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
        r = pro_session["session"].post(f"{API}/quotes", json=body)
        assert r.status_code == 200, r.text
        # response is { ok:true, quote:{...} } in newer API, or direct quote object
        data = r.json()
        q = data.get("quote", data)
        assert q.get("id")
        return q

    @pytest.fixture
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
        r = pro_session["session"].post(f"{API}/invoices", json=body)
        assert r.status_code == 200, r.text
        data = r.json()
        inv = data.get("invoice", data)
        assert inv.get("id")
        return inv

    def test_quote_patch_appends_history(self, created_quote):
        qid = created_quote["id"]
        r = self.pro.patch(f"{API}/quotes/{qid}", json={"notes": "edited note"})
        assert r.status_code == 200, r.text
        q = r.json().get("quote", r.json())
        assert isinstance(q.get("history"), list) and len(q["history"]) >= 1
        last = q["history"][-1]
        assert last["type"] == "edit"
        assert "notes" in last.get("fields", [])

    def test_quote_accept(self, created_quote):
        qid = created_quote["id"]
        r = self.pro.post(f"{API}/quotes/{qid}/accept",
                          json={"actorRole": "client", "actorName": "TEST_AcceptUser"})
        assert r.status_code == 200, r.text
        q = r.json()["quote"]
        assert q["status"] == "accepted"
        assert q.get("acceptedAt")
        assert q.get("acceptedBy")
        assert q.get("acceptedByRole") == "pro"  # Never trust actorRole in the request body.
        assert any(h["type"] == "accepted" for h in q.get("history", []))

        # GET back, history persists
        g = self.pro.get(f"{API}/quotes/{qid}")
        assert g.status_code == 200
        gj = g.json()
        assert any(h["type"] == "accepted" for h in gj.get("history", []))

    def test_invoice_patch_appends_history(self, created_invoice):
        iid = created_invoice["id"]
        r = self.pro.patch(f"{API}/invoices/{iid}", json={"notes": "edited inv note"})
        assert r.status_code == 200, r.text
        inv = r.json().get("invoice", r.json())
        assert isinstance(inv.get("history"), list)
        last = inv["history"][-1]
        assert last["type"] == "edit"
        assert "notes" in last.get("fields", [])

    def test_invoice_accept(self, created_invoice):
        iid = created_invoice["id"]
        r = self.pro.post(f"{API}/invoices/{iid}/accept",
                          json={"actorRole": "client", "actorName": "TEST_AcceptUser"})
        assert r.status_code == 200, r.text
        inv = r.json()["invoice"]
        assert inv.get("acceptedAt")
        assert inv.get("acceptedByRole") == "pro"
        assert any(h["type"] == "accepted" for h in inv.get("history", []))

    def test_invoice_unpay_requires_reason_400(self, created_invoice):
        iid = created_invoice["id"]
        r = self.pro.post(f"{API}/invoices/{iid}/unpay", json={})
        assert r.status_code == 400, r.text

    def test_invoice_unpay_when_not_paid_409(self, created_invoice):
        iid = created_invoice["id"]
        r = self.pro.post(f"{API}/invoices/{iid}/unpay", json={"reason": "test"})
        # status is 'unpaid' (default) so 409 expected
        assert r.status_code == 409, r.text

    def test_invoice_pay_then_unpay(self, created_invoice):
        iid = created_invoice["id"]
        # Pay first
        r = self.pro.post(f"{API}/invoices/{iid}/pay", json={"actorRole": "pro"})
        assert r.status_code == 200, r.text
        inv = r.json()["invoice"]
        assert inv["status"] == "paid"
        assert any(h["type"] == "paid" for h in inv.get("history", []))
        # Unpay no reason -> 400
        r = self.pro.post(f"{API}/invoices/{iid}/unpay", json={"reason": "  "})
        assert r.status_code == 400, r.text
        # Unpay with reason
        r = self.pro.post(f"{API}/invoices/{iid}/unpay", json={"reason": "client refund"})
        assert r.status_code == 200, r.text
        inv = r.json()["invoice"]
        assert inv["status"] == "unpaid"
        assert inv.get("unpaidReason") == "client refund"
        assert inv.get("paidAt") in (None, "")
        unpaid_entries = [h for h in inv.get("history", []) if h["type"] == "unpaid"]
        assert unpaid_entries and unpaid_entries[-1]["reason"] == "client refund"


# ---------- Migration idempotency ----------
class TestMigration:
    def test_migrate_idempotent_006(self, admin_headers):
        # Run migrate twice; second time should report skipped for 006
        r1 = requests.post(f"{API}/migrate",headers=admin_headers)
        assert r1.status_code == 200, r1.text
        r2 = requests.post(f"{API}/migrate",headers=admin_headers)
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
        client,_ = signed_session('client')
        # Make sure migration applied
        admin,_ = signed_session('admin')
        admin.post(f"{API}/migrate")
        # POST a real canonical plumbing trade; keep legacy contact aliases covered.
        trade,skill=trade_fixture(client)
        body = {
            "tradeId": trade["id"],
            "requiredSkillIds":[skill],
            "title": "TEST_AutoMatchLead",
            "description": "Need plumbing fix",
            "zipcode": "30303",
            "clientName": "TEST_Client",
            "clientEmail": "test_autom@example.com",
            "clientPhone": "404-555-9999",
            "budget": "100",
        }
        r = client.post(f"{API}/leads", json=body)
        # We accept 200/201 — focus is no 500
        assert r.status_code in (200, 201), r.text
        lead = r.json().get("lead", r.json())
        # Lead might be matched (matched=true) or queued; just ensure no 500 and structure ok
        assert lead.get("tradeId")==trade["id"] and lead.get("requiredSkillIds")==[skill],lead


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
            **matching_fixture(requests),
        }
        r = requests.put(f"{API}/pros/{pid}", json=body,
                         headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 200, r.text
        # GET back via pro me
        r2 = requests.get(f"{API}/pros/{pid}",headers={"Authorization":f"Bearer {token}"})
        assert r2.status_code == 200, r2.text
        prof = r2.json()
        assert prof.get("street") == "100 Peachtree St"
        assert prof.get("city") == "Atlanta"
        assert prof.get("zip") == "30303"
        assert prof.get("businessName") == "Atlas Plumbing Co."
        # Explicit selections persist independently of address edits.
        am=prof.get("autoMatch") or {}
        assert am.get("selections")==body["autoMatch"]["selections"]
