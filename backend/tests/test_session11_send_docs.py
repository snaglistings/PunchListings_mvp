"""Session 11 — Invoice/Quote send-routes + share viewer tests."""
import os
import pytest
import requests

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/') or \
    'https://runtime-inspector-2.preview.emergentagent.com'

PRO_EMAIL = os.environ.get('TEST_PRO_EMAIL', 'pro1@example.com')
PRO_PASSWORD = os.environ.get('TEST_PRO_PASSWORD', 'pro123')


@pytest.fixture(scope='session')
def session():
    s = requests.Session()
    s.headers.update({'Content-Type': 'application/json'})
    return s


@pytest.fixture(scope='session')
def pro_token(session):
    r = session.post(f'{BASE_URL}/api/auth/login',
                     json={'email': PRO_EMAIL, 'password': PRO_PASSWORD})
    assert r.status_code == 200, f'login failed: {r.status_code} {r.text}'
    return r.json().get('token')


@pytest.fixture(scope='session')
def pro_id(session, pro_token):
    r = session.get(f'{BASE_URL}/api/auth/me',
                    headers={'Authorization': f'Bearer {pro_token}'})
    assert r.status_code == 200
    me = r.json()
    return me.get('user', {}).get('id') or me.get('id')


@pytest.fixture(scope='session')
def seed_invoice(session, pro_token, pro_id):
    """Create a TEST_ invoice for the send tests."""
    payload = {
        'proId': pro_id,
        'clientName': 'TEST_Session11 Client',
        'clientEmail': 'test_s11@example.com',
        'clientPhone': '+15551237777',
        'lineItems': [{'desc': 'TEST_Send line', 'qty': 2, 'unitPrice': 50}],
        'subtotal': 100, 'markup': 0, 'markupAmt': 0,
        'tax': 0, 'taxAmt': 0, 'total': 100,
        'notes': 'TEST_session11 invoice for send tests',
    }
    r = session.post(f'{BASE_URL}/api/invoices', json=payload,
                     headers={'Authorization': f'Bearer {pro_token}'})
    assert r.status_code in (200, 201), f'invoice create: {r.status_code} {r.text}'
    inv = r.json()
    return inv.get('invoice') or inv


@pytest.fixture(scope='session')
def seed_quote(session, pro_token, pro_id):
    payload = {
        'proId': pro_id,
        'clientName': 'TEST_Session11 Quote Client',
        'clientEmail': 'test_s11q@example.com',
        'clientPhone': '+15551238888',
        'lineItems': [{'desc': 'TEST_Quote line', 'qty': 1, 'unitPrice': 75}],
        'subtotal': 75, 'markup': 0, 'markupAmt': 0,
        'tax': 0, 'taxAmt': 0, 'total': 75,
    }
    r = session.post(f'{BASE_URL}/api/quotes', json=payload,
                     headers={'Authorization': f'Bearer {pro_token}'})
    assert r.status_code in (200, 201), f'quote create: {r.status_code} {r.text}'
    q = r.json()
    return q.get('quote') or q


# --- Invoice send tests --------------------------------------------------

class TestInvoiceSend:
    def test_send_email_success(self, session, seed_invoice):
        inv_id = seed_invoice['id']
        r = session.post(
            f'{BASE_URL}/api/invoices/{inv_id}/send',
            json={'channel': 'email', 'to': 'someone@example.com'},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get('ok') is True
        assert data.get('channel') == 'email'
        assert 'shareUrl' in data and f'/share/invoice/{inv_id}' in data['shareUrl']

        # Verify history was appended
        rg = session.get(f'{BASE_URL}/api/invoices/{inv_id}')
        assert rg.status_code == 200
        inv = rg.json()
        assert inv.get('lastSentChannel') == 'email'
        assert inv.get('lastSentAt')
        sent = [h for h in (inv.get('history') or []) if h.get('type') == 'sent' and h.get('channel') == 'email']
        assert len(sent) >= 1
        assert sent[-1].get('provider') in ('resend', 'mock')

    def test_send_sms_mock(self, session, seed_invoice):
        inv_id = seed_invoice['id']
        r = session.post(
            f'{BASE_URL}/api/invoices/{inv_id}/send',
            json={'channel': 'sms', 'to': '+15551237777'},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get('ok') is True
        # TWILIO_FROM_NUMBER empty → expect mock
        assert (data.get('result') or {}).get('mock') is True

        rg = session.get(f'{BASE_URL}/api/invoices/{inv_id}')
        sent = [h for h in (rg.json().get('history') or []) if h.get('type') == 'sent' and h.get('channel') == 'sms']
        assert len(sent) >= 1
        assert sent[-1].get('provider') == 'mock'

    def test_send_link(self, session, seed_invoice):
        inv_id = seed_invoice['id']
        r = session.post(
            f'{BASE_URL}/api/invoices/{inv_id}/send',
            json={'channel': 'link'},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data['shareUrl'].endswith(f'/share/invoice/{inv_id}')

    def test_send_email_no_recipient(self, session, seed_invoice):
        inv_id = seed_invoice['id']
        r = session.post(
            f'{BASE_URL}/api/invoices/{inv_id}/send',
            json={'channel': 'email'},
        )
        assert r.status_code == 400
        assert 'recipient email' in (r.json().get('error') or '').lower()

    def test_send_sms_no_recipient(self, session, seed_invoice):
        inv_id = seed_invoice['id']
        r = session.post(
            f'{BASE_URL}/api/invoices/{inv_id}/send',
            json={'channel': 'sms'},
        )
        assert r.status_code == 400
        assert 'recipient phone' in (r.json().get('error') or '').lower()

    def test_send_not_found(self, session):
        r = session.post(
            f'{BASE_URL}/api/invoices/non-existent-id/send',
            json={'channel': 'link'},
        )
        assert r.status_code == 404


# --- Quote send tests ----------------------------------------------------

class TestQuoteSend:
    def test_send_email_success(self, session, seed_quote):
        qid = seed_quote['id']
        r = session.post(
            f'{BASE_URL}/api/quotes/{qid}/send',
            json={'channel': 'email', 'to': 'someone@example.com'},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get('ok') is True
        assert f'/share/estimate/{qid}' in data['shareUrl']

        rg = session.get(f'{BASE_URL}/api/quotes/{qid}')
        q = rg.json()
        assert q.get('lastSentChannel') == 'email'
        sent = [h for h in (q.get('history') or []) if h.get('type') == 'sent']
        assert len(sent) >= 1

    def test_send_sms_mock(self, session, seed_quote):
        qid = seed_quote['id']
        r = session.post(
            f'{BASE_URL}/api/quotes/{qid}/send',
            json={'channel': 'sms', 'to': '+15551238888'},
        )
        assert r.status_code == 200
        assert (r.json().get('result') or {}).get('mock') is True

    def test_send_link(self, session, seed_quote):
        qid = seed_quote['id']
        r = session.post(
            f'{BASE_URL}/api/quotes/{qid}/send',
            json={'channel': 'link'},
        )
        assert r.status_code == 200
        assert r.json()['shareUrl'].endswith(f'/share/estimate/{qid}')

    def test_send_email_no_recipient(self, session, seed_quote):
        qid = seed_quote['id']
        r = session.post(
            f'{BASE_URL}/api/quotes/{qid}/send',
            json={'channel': 'email'},
        )
        assert r.status_code == 400


# --- Share viewer pages --------------------------------------------------

class TestSharePages:
    def test_share_invoice_renders(self, session, seed_invoice):
        r = session.get(f'{BASE_URL}/share/invoice/{seed_invoice["id"]}')
        assert r.status_code == 200
        assert '<html' in r.text.lower()

    def test_share_estimate_renders(self, session, seed_quote):
        r = session.get(f'{BASE_URL}/share/estimate/{seed_quote["id"]}')
        assert r.status_code == 200
        assert '<html' in r.text.lower()


# --- Regression: session-10 features -------------------------------------

class TestRegression:
    def test_migration_idempotent(self, session):
        r = session.post(f'{BASE_URL}/api/migrate')
        assert r.status_code in (200, 201)
        # Run again — should not error
        r2 = session.post(f'{BASE_URL}/api/migrate')
        assert r2.status_code in (200, 201)

    def test_invoice_accept_still_works(self, session, pro_token, pro_id):
        # Create new invoice, accept it, expect history entry
        r = session.post(f'{BASE_URL}/api/invoices',
                         json={'proId': pro_id, 'clientName': 'TEST_AcceptReg',
                               'lineItems': [{'desc': 'x', 'qty': 1, 'unitPrice': 10}],
                               'subtotal': 10, 'total': 10},
                         headers={'Authorization': f'Bearer {pro_token}'})
        assert r.status_code in (200, 201)
        inv = (r.json().get('invoice') or r.json())
        iid = inv['id']
        ra = session.post(f'{BASE_URL}/api/invoices/{iid}/accept',
                          json={'actorRole': 'client', 'actorName': 'TEST_AcceptReg'})
        assert ra.status_code == 200
        rg = session.get(f'{BASE_URL}/api/invoices/{iid}')
        assert rg.json().get('acceptedAt')
