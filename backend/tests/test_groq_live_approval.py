import asyncio
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import groq_live_approval as a
import groq_live_qualification as q

NOW=datetime(2026,12,7,5,0,tzinfo=timezone.utc)
T=int(NOW.timestamp())
BIND={"commit":"a"*40,"runner_id":"mock-runner","database_id":q.DB,"fixture_hash":q.FIXTURE_HASH,"now":NOW}

def fixture(**changes):
    record={"approvalId":"fixture-one","commit":BIND["commit"],"runnerId":BIND["runner_id"],"databaseId":BIND["database_id"],"fixtureHash":BIND["fixture_hash"],"model":a.MODEL,"maxAttempts":1,"issuedAt":T-10,"expiresAt":T+100,"tariffVerifiedAt":T-60,"inputRate":170000,"outputRate":360000,"budgetMicroUsd":50000,**changes}
    key=Ed25519PrivateKey.generate()
    return record,key.sign(a.canonical(record)),key.public_key().public_bytes(Encoding.Raw,PublicFormat.Raw)

def test_cost_and_signed_binding():
    r,s,k=fixture()
    assert a.validate(r,s,k,**BIND)==22651
    with pytest.raises(a.ApprovalError): a.validate({**r,"budgetMicroUsd":49999},s,k,**BIND)
    for changes in ({"maxAttempts":2},{"maxAttempts":True},{"commit":"b"*40},{"runnerId":"other"},{"databaseId":"other"},{"fixtureHash":"b"*64},{"model":"other"},{"expiresAt":T},{"expiresAt":T+1000},{"tariffVerifiedAt":T-90000},{"inputRate":1},{"budgetMicroUsd":22650},{"budgetMicroUsd":50001},{"budgetMicroUsd":True}):
        with pytest.raises(a.ApprovalError): a.validate(*fixture(**changes),**BIND)

def test_atomic_single_use_and_durable_receipt(tmp_path):
    tmp_path.chmod(0o700)
    r,s,k=fixture()
    def consume(_):
        try: return a.consume(r,s,k,str(tmp_path),**BIND)
        except a.ApprovalError: return None
    with ThreadPoolExecutor(max_workers=8) as pool:
        results=list(pool.map(consume,range(20)))
    receipts=[x for x in results if x is not None]
    assert len(receipts)==1 and receipts[0]["reservedMicroUsd"]==22651
    files=list(tmp_path.iterdir())
    assert len(files)==1 and files[0].stat().st_mode&0o777==0o600
    with pytest.raises(a.ApprovalError,match="already consumed"): a.consume(r,s,k,str(tmp_path),**BIND)

def test_unsafe_journal_and_invalid_signature(tmp_path):
    tmp_path.chmod(0o755)
    with pytest.raises(a.ApprovalError): a.consume(*fixture(),str(tmp_path),**BIND)
    assert not list(tmp_path.iterdir())
    tmp_path.chmod(0o700)
    r,s,k=fixture()
    with pytest.raises(a.ApprovalError): a.consume(r,b"x"*64,k,str(tmp_path),**BIND)
    assert not list(tmp_path.iterdir())

@pytest.mark.skipif(os.environ.get("GROQ_TEST_MONGO")!="true",reason="disposable CI Mongo only")
def test_signed_reservation_precedes_one_mock_attempt(tmp_path):
    from motor.motor_asyncio import AsyncIOMotorClient
    sha=q.check_environment(os.environ)
    bind={**BIND,"commit":sha}
    r,s,k=fixture(commit=sha)
    tmp_path.chmod(0o700)
    receipt=a.consume(r,s,k,str(tmp_path),**bind)
    async def exercise():
        client=AsyncIOMotorClient(q.URI,serverSelectionTimeoutMS=3000)
        # Dedicated mock database is fresh in CI; use a distinct test name through
        # a monkeypatch fixture rather than erase another test's evidence.
        try:
            old=q.DB
            q.DB="groq_signed_approval_disposable"
            D=client[q.DB]
            # Bind actual database identity in the signed approval before dispatch.
            local={**bind,"database_id":q.DB}
            rec,sig,key=fixture(approvalId="fixture-two",commit=sha,databaseId=q.DB)
            permit=a.consume(rec,sig,key,str(tmp_path),**local)
            result=await q.run_mock(D,sha,approval_receipt=permit)
            assert result["attempts"]==1 and result["liveCalls"]==0 and result["outcome"]=="PASS"
            with pytest.raises(a.ApprovalError,match="already consumed"): a.consume(rec,sig,key,str(tmp_path),**local)
        finally:
            q.DB=old
            client.close()
    asyncio.run(exercise())
