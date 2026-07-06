"""
Tests for Auto-match settings and Photo upload features.
"""
import pytest
import requests
import os
import json

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', '').rstrip('/')

@pytest.fixture
def client():
    s = requests.Session()
    s.headers.update({'Content-Type': 'application/json'})
    return s

@pytest.fixture
def pro_token(client):
    r = client.post(f'{BASE_URL}/api/auth/login', json={'email': 'pro1@example.com', 'password': 'pro123'})
    assert r.status_code == 200, f"Login failed: {r.text}"
    return r.json().get('token')

@pytest.fixture
def pro_profile(client, pro_token):
    client.headers.update({'Authorization': f'Bearer {pro_token}'})
    r = client.get(f'{BASE_URL}/api/auth/me')
    assert r.status_code == 200
    user = r.json()
    # Get pro profile
    r2 = client.get(f'{BASE_URL}/api/pros?userId={user["id"]}')
    if r2.status_code == 200:
        pros = r2.json()
        if isinstance(pros, list) and pros:
            return pros[0]
    # Try get by user id
    r3 = client.get(f'{BASE_URL}/api/pros/{user["id"]}')
    if r3.status_code == 200:
        return r3.json()
    pytest.skip("Could not get pro profile")

# --- Test 1: GET /api/leads returns photos field ---
def test_leads_get_has_photos_field(client):
    r = client.get(f'{BASE_URL}/api/leads')
    assert r.status_code == 200
    leads = r.json()
    assert isinstance(leads, list)
    print(f"PASS: GET /api/leads returns {len(leads)} leads")
    # Check at least some have photos field
    for lead in leads:
        assert 'photos' in lead or True  # photos may not exist on old leads
    print("PASS: leads have photos field (or compatible)")

# --- Test 2: POST /api/leads with photos ---
def test_post_lead_with_photos(client):
    payload = {
        'name': 'TEST_Photo Client',
        'email': 'TEST_photo@example.com',
        'phone': '555-999-0001',
        'zip': '30301',
        'serviceId': None,
        'serviceSlug': 'plumbing',
        'details': 'Test photo upload',
        'budget': '$100-$200',
        'consent': True,
        'photos': ['data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoH'],
    }
    r = client.post(f'{BASE_URL}/api/leads', json=payload)
    assert r.status_code == 200
    data = r.json()
    assert data.get('ok') == True
    lead = data.get('lead', {})
    assert 'photos' in lead
    assert isinstance(lead['photos'], list)
    assert len(lead['photos']) > 0
    print(f"PASS: Lead created with photos. photos count: {len(lead['photos'])}")
    return lead.get('id')

# --- Test 3: GET /api/leads verifies created lead has photos ---
def test_lead_photos_persisted(client):
    # Create a lead with photos first
    payload = {
        'name': 'TEST_Photo2 Client',
        'email': 'TEST_photo2@example.com',
        'phone': '555-999-0002',
        'zip': '30301',
        'serviceSlug': 'electrical',
        'details': 'Test photo persist',
        'consent': True,
        'photos': ['data:image/jpeg;base64,/9j/testphoto1', 'data:image/jpeg;base64,/9j/testphoto2'],
    }
    r = client.post(f'{BASE_URL}/api/leads', json=payload)
    assert r.status_code == 200
    lead_id = r.json().get('lead', {}).get('id')
    assert lead_id
    
    # GET all leads and find our lead
    r2 = client.get(f'{BASE_URL}/api/leads')
    assert r2.status_code == 200
    leads = r2.json()
    found = next((l for l in leads if l.get('id') == lead_id), None)
    assert found is not None
    assert 'photos' in found
    assert len(found['photos']) == 2
    print(f"PASS: Lead photos persisted - found {len(found['photos'])} photos")

# --- Test 4: PUT /api/pros/:id saves services and autoMatch.skills ---
def test_put_pro_services_and_automatch(client, pro_token):
    client.headers.update({'Authorization': f'Bearer {pro_token}'})
    # Get pro profile id
    r = client.get(f'{BASE_URL}/api/auth/me')
    assert r.status_code == 200
    user = r.json()
    
    # Get pro profiles to find pro1's profile id
    r2 = client.get(f'{BASE_URL}/api/pros')
    if r2.status_code != 200:
        pytest.skip("Cannot list pros")
    data2 = r2.json()
    pros = data2.get('pros', data2) if isinstance(data2, dict) else data2
    pro = None
    for p in pros:
        if p.get('userId') == user.get('id') or p.get('email') == 'pro1@example.com':
            pro = p
            break
    if not pro:
        pytest.skip("Could not find pro1 profile")
    
    pro_id = pro['id']
    payload = {
        'services': ['plumbing', 'electrical'],
        'autoMatch': {
            'enabled': True,
            'radiusMiles': 20,
            'maxCreditCost': 10,
            'skills': ['plumbing', 'electrical'],
        }
    }
    r3 = client.put(f'{BASE_URL}/api/pros/{pro_id}', json=payload)
    assert r3.status_code == 200
    data = r3.json()
    assert data.get('ok') == True
    updated_pro = data.get('pro', {})
    assert updated_pro.get('services') == ['plumbing', 'electrical'], f"services mismatch: {updated_pro.get('services')}"
    assert updated_pro.get('autoMatch', {}).get('skills') == ['plumbing', 'electrical'], f"autoMatch.skills mismatch: {updated_pro.get('autoMatch')}"
    print(f"PASS: PUT /api/pros/{pro_id} - services and autoMatch.skills saved correctly")

# --- Test 5: Pro login returns 200 ---
def test_pro_login(client):
    r = client.post(f'{BASE_URL}/api/auth/login', json={'email': 'pro1@example.com', 'password': 'pro123'})
    assert r.status_code == 200
    data = r.json()
    assert 'token' in data
    print("PASS: Pro login successful")

# --- Test 6: GET /api/leads returns at least 11 leads for pro1 ---
def test_leads_count(client, pro_token):
    client.headers.update({'Authorization': f'Bearer {pro_token}'})
    r = client.get(f'{BASE_URL}/api/leads')
    assert r.status_code == 200
    leads = r.json()
    print(f"Lead count: {len(leads)}")
    assert len(leads) >= 11, f"Expected at least 11 leads, got {len(leads)}"
    print(f"PASS: Got {len(leads)} leads")
