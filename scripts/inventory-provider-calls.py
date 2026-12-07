#!/usr/bin/env python3
"""Read immutable Git source blobs for outbound-call candidates; no network or excerpts."""
import argparse
import bisect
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
    "openstreetmap": r"nominatim\.openstreetmap\.org|tile\.openstreetmap\.org|OSM_TILES|NOMINATIM_LIVE",
    "other_provider": r"api\.openai\.com|OPENAI_API_KEY|generativelanguage\.googleapis\.com|EMERGENT_LLM_KEY",
    "generic_transport": r"\b(?:fetch(?:Impl)?|axios(?:\.\w+)?|requests\.(?:get|post|put|delete|request)|httpx\.(?:get|post|AsyncClient|Client)|urllib\.request|https?\.request|WebSocket|EventSource|XMLHttpRequest)\s*\(",
    "browser_resource": r"\b(?:src|srcSet|poster|href)\s*=|\.src\s*=|(?:new\s+Image|setHTML|sendBeacon|window\.open)\s*\(|\burl\s*\(",
    "external_url": r"https?://|(?<!:)//(?:[a-z0-9-]+\.)+[a-z]{2,}",
}
EXTS={".py",".js",".jsx",".ts",".tsx",".mjs",".cjs",".sh",".yaml",".yml",".json",".html",".css",".svg",".toml",".ini",".conf",".ps1",".bat",".cmd"}

def inventory(root, revision="HEAD"):
    root=pathlib.Path(root)
    def git(*args):
        return subprocess.check_output(["git","-C",str(root),*args])
    sha=git("rev-parse","--verify","--end-of-options",revision+"^{commit}").decode().strip()
    tree=git("ls-tree","-r","-z",sha)
    results=[]; skipped=[]; scanned=0; eligible=0
    for entry in tree.split(b"\0"):
        if not entry: continue
        meta, raw_name=entry.split(b"\t",1)
        mode, kind, oid=meta.decode("ascii").split()
        name=raw_name.decode("utf-8","surrogateescape")
        if mode=="120000" or kind=="commit":
            skipped.append({"file":name,"reason":"symlink or submodule; target not inspected"})
            continue
        if kind!="blob" or pathlib.PurePosixPath(name).suffix.lower() not in EXTS: continue
        eligible+=1
        try:
            source=git("cat-file","blob",oid).decode("utf-8")
        except (UnicodeError,subprocess.CalledProcessError):
            skipped.append({"file":name,"reason":"unreadable source blob"})
            continue
        if source.startswith("version https://git-lfs.github.com/spec/v1\n"):
            skipped.append({"file":name,"reason":"Git LFS pointer; object not inspected"})
            continue
        scanned+=1
        newlines=[m.start() for m in re.finditer("\n",source)]
        lines={}
        for category, pattern in PATTERNS.items():
            for match in re.finditer(pattern,source,re.I):
                number=bisect.bisect_left(newlines,match.start())+1
                lines.setdefault(number,set()).add(category)
        for number,categories in sorted(lines.items()):
            results.append({"file":name,"line":number,"categories":sorted(categories)})
    return {"commit":sha,"eligibleSourceFiles":eligible,"scannedSourceFiles":scanned,
            "uninspected":skipped,"eligibleCoverageComplete":eligible==scanned and not skipped,
            "candidates":results,"qualification":"candidate inventory only; review dynamic URLs, SDKs, proxies, client bundles and egress separately"}

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--revision",default="HEAD")
    args=parser.parse_args()
    report=inventory(pathlib.Path(__file__).resolve().parents[1],args.revision)
    print(json.dumps(report,indent=2))
    raise SystemExit(0 if report["eligibleCoverageComplete"] else 2)
