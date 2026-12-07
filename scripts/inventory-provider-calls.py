#!/usr/bin/env python3
"""Read-only tracked-source candidate inventory. No credentials, excerpts or network."""
import json
import pathlib
import re
import subprocess

PATTERNS = {
    "google_places": r"maps\.googleapis\.com|places\.googleapis\.com|GOOGLE_PLACES_API_KEY|google\.maps\.places",
    "business_profile": r"mybusiness(?:accountmanagement|businessinformation)?\.googleapis\.com|business\.manage",
    "groq": r"api\.groq\.com|GROQ_API_KEY|\bGroq\s*\(",
    "stripe": r"api\.stripe\.com|STRIPE_(?:API|SECRET)_KEY|StripeCheckout|\bstripe\.",
    "resend": r"api\.resend\.com|RESEND_API_KEY|\bResend\s*\(",
    "twilio": r"api\.twilio\.com|TWILIO_(?:ACCOUNT_SID|AUTH_TOKEN)|\btwilio\.",
    "other_provider": r"api\.openai\.com|OPENAI_API_KEY|generativelanguage\.googleapis\.com|EMERGENT_LLM_KEY",
    "generic_transport": r"\b(?:fetch|axios|requests\.(?:get|post|put|delete|request)|httpx\.(?:get|post|AsyncClient|Client)|urllib\.request|https?\.request|WebSocket)\s*\(",
    "external_url": r"https?://",
}
EXTS={".py",".js",".jsx",".ts",".tsx",".mjs",".cjs",".sh",".yaml",".yml"}
def inventory(root):
    root=pathlib.Path(root)
    raw=subprocess.check_output(["git","-C",str(root),"ls-files","-z"])
    sha=subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
    results=[]; skipped=[]; scanned=0
    for name in sorted(raw.decode("utf-8","surrogateescape").split("\0")):
        if not name or pathlib.PurePosixPath(name).suffix not in EXTS: continue
        path=root/name
        if path.is_symlink() or not path.is_file(): skipped.append(name); continue
        try: lines=path.read_text(encoding="utf-8").splitlines()
        except (UnicodeError,OSError): skipped.append(name);continue
        scanned+=1
        for n,line in enumerate(lines,1):
            categories=[k for k,p in PATTERNS.items() if re.search(p,line,re.I)]
            if categories: results.append({"file":name,"line":n,"categories":categories})
    return {"commit":sha,"scannedSourceFiles":scanned,"unreadableOrSymlink":skipped,"candidates":results,
            "qualification":"candidate inventory only; review dynamic URLs, SDKs, proxies, client bundles and egress separately"}
if __name__=="__main__":
    print(json.dumps(inventory(pathlib.Path(__file__).resolve().parents[1]),indent=2))
