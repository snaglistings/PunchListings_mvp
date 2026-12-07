"""Owner-signed one-shot authorization and conservative cost preflight.
Used by mock qualification only until the real execution environment is approved.
"""
import hashlib
import json
import os
import re
import stat
from datetime import datetime, timezone
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

MODEL="openai/gpt-oss-20b"
INPUT_BOUND=131072
OUTPUT_BOUND=1024
# USD microdollars per million tokens. Conservative documented rate floors,
# not a tariff guarantee. Owner must verify actual account tariff before signing.
INPUT_RATE_FLOOR=170000
OUTPUT_RATE_FLOOR=360000
MAX_BUDGET_MICROUSD=50000
FIELDS={"approvalId","commit","runnerId","databaseId","fixtureHash","model","maxAttempts",
        "issuedAt","expiresAt","tariffVerifiedAt","inputRate","outputRate","budgetMicroUsd"}

class ApprovalError(Exception):
    pass

def canonical(record):
    return json.dumps(record,sort_keys=True,separators=(",",":"),ensure_ascii=True,allow_nan=False).encode("ascii")

def utc_seconds(now=None):
    return int((now or datetime.now(timezone.utc)).timestamp())

def conservative_cost(input_rate,output_rate):
    if type(input_rate) is not int or type(output_rate) is not int or not INPUT_RATE_FLOOR<=input_rate<=10000000 or not OUTPUT_RATE_FLOOR<=output_rate<=10000000:
        raise ApprovalError("rate ceilings invalid")
    return (INPUT_BOUND*input_rate+OUTPUT_BOUND*output_rate+999999)//1000000

def validate(record,signature,public_key,*,commit,runner_id,database_id,fixture_hash,now=None):
    if not isinstance(record,dict) or set(record)!=FIELDS:
        raise ApprovalError("approval shape invalid")
    if any(not isinstance(record[k],str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}",record[k]) for k in ("approvalId","runnerId","databaseId")):
        raise ApprovalError("approval identity invalid")
    if not re.fullmatch(r"[a-f0-9]{40}",commit) or not re.fullmatch(r"[a-f0-9]{64}",fixture_hash):
        raise ApprovalError("candidate identity invalid")
    expected={"commit":commit,"runnerId":runner_id,"databaseId":database_id,"fixtureHash":fixture_hash,"model":MODEL,"maxAttempts":1}
    if any(record[k]!=v for k,v in expected.items()) or type(record["maxAttempts"]) is not int:
        raise ApprovalError("approval binding mismatch")
    for k in ("issuedAt","expiresAt","tariffVerifiedAt","budgetMicroUsd"):
        if type(record[k]) is not int: raise ApprovalError("approval numeric field invalid")
    moment=utc_seconds(now)
    if not (record["issuedAt"]<=moment<record["expiresAt"]<=record["issuedAt"]+900
            and moment-86400<=record["tariffVerifiedAt"]<=record["issuedAt"]):
        raise ApprovalError("approval or tariff verification expired")
    maximum=conservative_cost(record["inputRate"],record["outputRate"])
    if not maximum<=record["budgetMicroUsd"]<=MAX_BUDGET_MICROUSD:
        raise ApprovalError("approved budget insufficient or above safety ceiling")
    try:
        Ed25519PublicKey.from_public_bytes(public_key).verify(signature,canonical(record))
    except (ValueError,TypeError,InvalidSignature):
        raise ApprovalError("approval signature invalid") from None
    return maximum

def consume(record,signature,public_key,journal,*,commit,runner_id,database_id,fixture_hash,now=None):
    maximum=validate(record,signature,public_key,commit=commit,runner_id=runner_id,database_id=database_id,fixture_hash=fixture_hash,now=now)
    # Owner must preserve this private, durable journal across runner restarts.
    # Atomic creation on the same filesystem consumes an approval before dispatch;
    # never remove a receipt even after a failure or ambiguous transport outcome.
    if not os.path.isabs(journal):
        raise ApprovalError("absolute private journal required")
    fd=os.open(journal,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        info=os.fstat(fd)
        if info.st_uid!=os.geteuid() or stat.S_IMODE(info.st_mode)!=0o700:
            raise ApprovalError("private owner journal required")
        name=hashlib.sha256(record["approvalId"].encode()).hexdigest()+".json"
        receipt={"approvalDigest":hashlib.sha256(canonical(record)).hexdigest(),
                 "commit":commit,"fixtureHash":fixture_hash,"reservedMicroUsd":maximum,
                 "consumedAt":utc_seconds(now),"maxAttempts":1}
        try:
            out=os.open(name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=fd)
        except FileExistsError:
            raise ApprovalError("approval already consumed") from None
        with os.fdopen(out,"wb") as stream:
            stream.write(canonical(receipt)+b"\n")
            stream.flush()
            os.fsync(stream.fileno())
        os.fsync(fd)
        return receipt
    finally:
        os.close(fd)
