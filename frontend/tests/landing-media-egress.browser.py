"""Standalone browser qualification of landing URL policy, not full React acceptance.
All requests are intercepted; no app server, credentials, or external network needed.
Requires Python playwright and an installed Chromium (PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH).
"""
import base64
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:27096"
MODULE = (Path(__file__).resolve().parents[1] / "lib" / "landing-media-safety.mjs").read_text(encoding="utf-8")
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=")
ASSET = BASE + "/api/landing-media/assets/asset-1?v=1796644800000"
requests = []
unexpected = []

def intercept(route):
    url = route.request.url
    requests.append(url)
    if url == BASE + "/":
        route.fulfill(status=200, content_type="text/html", body="<html><body>Offline media test</body></html>")
    elif url == BASE + "/policy.mjs":
        route.fulfill(status=200, content_type="text/javascript", body=MODULE)
    elif url == ASSET:
        route.fulfill(status=200, content_type="image/png", body=PNG)
    elif url == BASE + "/favicon.ico":
        route.fulfill(status=204, body="")
    else:
        unexpected.append(url)
        route.abort()

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH") or None,
        headless=True,
    )
    try:
        context = browser.new_context(service_workers="block")
        context.route("**/*", intercept)
        page = context.new_page()
        page.goto(BASE + "/")
        result = page.evaluate("""async () => {
          const { safeLandingMediaUrl } = await import('/policy.mjs');
          const denied = [
            'https://tracker.invalid/asset.png',
            '//tracker.invalid/video.mp4',
            '/api/landing-media/assets/other',
            '/api/landing-media/assets/asset-1?v=1&redirect=https://tracker.invalid',
            '/api/landing-media/assets/asset-1#unsafe',
          ];
          for (const mediaUrl of denied) {
            const item = {id:'asset-1',mediaUrl};
            const url = safeLandingMediaUrl(item);
            if (url) {
              for (const kind of ['img','video']) {
                const el=document.createElement(kind);
                el.src=url; document.body.append(el);
              }
              const preload=new Image(); preload.src=url;
            }
          }
          const fallback = safeLandingMediaUrl({id:'asset-1',url:'https://tracker.invalid/fallback.png'});
          const local=safeLandingMediaUrl({id:'asset-1',mediaUrl:'/api/landing-media/assets/asset-1?v=1796644800000'});
          const img=new Image(); img.src=local; document.body.append(img);
          await new Promise(resolve => { if(img.complete)resolve();else {img.onload=resolve;img.onerror=resolve;} });
          return {denied:denied.every(mediaUrl=>safeLandingMediaUrl({id:'asset-1',mediaUrl})===null),
            fallbackRejected:fallback===null,localAllowed:local!==null};
        }""")
        assert result == {"denied": True, "fallbackRejected": True, "localAllowed": True}, result
        assert ASSET in requests, "local positive-control request not observed"
        assert not unexpected, unexpected
        print("PASS: browser URL guard, blocked legacy fallback, mocked local positive control; zero unexpected requests")
    finally:
        browser.close()
